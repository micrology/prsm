import { Router } from 'express'
import * as decoding from 'lib0/decoding'
import * as Y from 'yjs'
import { WebsocketProvider } from 'y-websocket'
import WebSocket from 'ws'

const TIMEOUT = 10000
const FACTOR_FIELDS = new Set([
  'label',
  'x',
  'y',
  'style',
  'overrides',
  'note',
  'value',
  'hidden',
  'locked',
])
const LINK_FIELDS = new Set([
  'label',
  'source',
  'target',
  'style',
  'overrides',
  'note',
  'hidden',
  'curve',
])

/** An HTTP error safe to return to an API caller. */
class ApiError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

/** Connect to the same PRSM 4 room used by the browser. */
async function connect(url, room) {
  const doc = new Y.Doc()
  const provider = new WebsocketProvider(url, `prsm4${room.toUpperCase()}`, doc, {
    WebSocketPolyfill: WebSocket,
    disableBc: true,
  })
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new ApiError(504, 'WebSocket sync timed out')), TIMEOUT)
      provider.on('synced', (synced) => {
        if (!synced) return
        clearTimeout(timer)
        resolve()
      })
    })
    return { doc, provider }
  } catch (error) {
    provider.destroy()
    doc.destroy()
    throw error
  }
}

/** Wait for the server to echo the exact Yjs update before reporting a successful write. */
function commit(doc, provider, change) {
  return new Promise((resolve, reject) => {
    const origin = Symbol('API write')
    let expected
    const socket = provider.ws
    const cleanup = () => {
      clearTimeout(timer)
      doc.off('update', onUpdate)
      socket.removeEventListener('message', onMessage)
      socket.removeEventListener('close', onClose)
    }
    const onUpdate = (update, updateOrigin) => {
      if (updateOrigin === origin) expected = update
    }
    const onMessage = (event) => {
      const decoder = decoding.createDecoder(new Uint8Array(event.data))
      if (decoding.readVarUint(decoder) !== 0 || decoding.readVarUint(decoder) !== 2) return
      const update = decoding.readVarUint8Array(decoder)
      if (expected && Buffer.from(update).equals(Buffer.from(expected))) {
        cleanup()
        resolve()
      }
    }
    const onClose = () => {
      cleanup()
      reject(new ApiError(503, 'WebSocket disconnected before the update was confirmed'))
    }
    const timer = setTimeout(() => {
      cleanup()
      reject(new ApiError(504, 'WebSocket update was not confirmed'))
    }, TIMEOUT)
    doc.on('update', onUpdate)
    socket.addEventListener('message', onMessage)
    socket.addEventListener('close', onClose)
    try {
      doc.transact(change, origin)
      if (!expected) {
        cleanup()
        resolve()
      }
    } catch (error) {
      cleanup()
      reject(error)
    }
  })
}

/** Check a request object and reject fields outside the native record format. */
function fields(value, allowed, name) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || !Object.keys(value).length) {
    throw new ApiError(400, `${name} must be a non-empty object`)
  }
  for (const key of Object.keys(value)) {
    const attribute = (allowed === FACTOR_FIELDS || allowed === LINK_FIELDS) && /^att\d+$/.test(key)
    if (!allowed.has(key) && !attribute) throw new ApiError(400, `Unsupported field: ${key}`)
  }
}

/** Validate editable factor or link properties. */
function validateRecord(doc, rec, kind) {
  if ('label' in rec && typeof rec.label !== 'string') {
    throw new ApiError(400, 'label must be a string')
  }
  for (const key of ['x', 'y', 'value']) {
    if (key in rec && (typeof rec[key] !== 'number' || !Number.isFinite(rec[key]))) {
      throw new ApiError(400, `${key} must be a number`)
    }
  }
  for (const key of ['hidden', 'locked']) {
    if (key in rec && typeof rec[key] !== 'boolean') {
      throw new ApiError(400, `${key} must be a boolean`)
    }
  }
  if (
    rec.note != null &&
    typeof rec.note !== 'string' &&
    (typeof rec.note !== 'object' || !Array.isArray(rec.note.ops))
  ) {
    throw new ApiError(400, 'note must be text or a Quill delta')
  }
  if ('style' in rec && doc.getMap('styles').get(rec.style)?.kind !== kind) {
    throw new ApiError(400, `Unknown ${kind} style`)
  }
  if ('overrides' in rec) validateCss(rec.overrides)
  if (
    'curve' in rec &&
    (!rec.curve ||
      ![-1, 1].includes(rec.curve.side) ||
      typeof rec.curve.roundness !== 'number' ||
      !Number.isFinite(rec.curve.roundness))
  ) {
    throw new ApiError(400, 'curve must have a side of -1 or 1 and a numeric roundness')
  }
}

/** Validate Cytoscape style properties, with null meaning removal. */
function validateCss(css) {
  if (!css || typeof css !== 'object' || Array.isArray(css)) {
    throw new ApiError(400, 'CSS must be an object')
  }
  for (const [key, value] of Object.entries(css)) {
    if (
      ['__proto__', 'constructor', 'prototype'].includes(key) ||
      (value !== null &&
        typeof value !== 'string' &&
        !(typeof value === 'number' && Number.isFinite(value)) &&
        !(
          Array.isArray(value) &&
          value.every((item) => typeof item === 'number' && Number.isFinite(item))
        ))
    ) {
      throw new ApiError(400, `Invalid CSS property: ${key}`)
    }
  }
}

/** Merge a partial CSS update without disturbing other overrides. */
function mergeCss(current, patch) {
  const result = { ...current }
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) delete result[key]
    else result[key] = value
  }
  return result
}

/** Require valid distinct factors and prevent duplicate directed links. */
function validateLink(doc, link, currentId) {
  const nodes = doc.getMap('nodes')
  if (
    typeof link.source !== 'string' ||
    typeof link.target !== 'string' ||
    link.source === link.target ||
    !nodes.has(link.source) ||
    !nodes.has(link.target) ||
    nodes.get(link.source).cluster ||
    nodes.get(link.target).cluster
  ) {
    throw new ApiError(400, 'Link endpoints must be two distinct existing factors')
  }
  for (const [id, edge] of doc.getMap('edges')) {
    if (id !== currentId && edge.source === link.source && edge.target === link.target) {
      throw new ApiError(409, 'A link with these endpoints already exists')
    }
  }
}

/** Attach the Yjs key as the externally visible identifier. */
function record(id, value) {
  return { ...value, id }
}

/** Retrieve an existing record or return a 404. */
function existing(map, id, type) {
  const value = map.get(id)
  if (!value) throw new ApiError(404, `${type} not found`)
  return value
}

/** Remove a factor, its links and collection claims in one transaction. */
function removeFactor(doc, id) {
  const nodes = doc.getMap('nodes')
  for (const [key, edge] of doc.getMap('edges')) {
    if (edge.source === id || edge.target === id) doc.getMap('edges').delete(key)
  }
  for (const [key, node] of nodes) {
    if (node.inCluster !== id || key === id) continue
    const { inCluster, ...rest } = node
    nodes.set(key, rest)
  }
  for (const [key, region] of doc.getMap('regions')) {
    if (region.kind !== 'collection' || !region.memberIds.includes(id)) continue
    const memberIds = region.memberIds.filter((member) => member !== id)
    if (memberIds.length) doc.getMap('regions').set(key, { ...region, memberIds })
    else doc.getMap('regions').delete(key)
  }
  nodes.delete(id)
}

/**
 * Register the native PRSM 4 map endpoints.
 * @param {string} websocket PRSM 4 websocket server URL.
 * @returns {import('express').Router} Map API router.
 */
export function mapRouter(websocket) {
  const router = Router()
  /** Synchronize, validate and clean up for one request. */
  const handle = (write, action) => async (req, res) => {
    let connection
    try {
      connection = await connect(websocket, req.params.room)
      const { doc, provider } = connection
      const meta = doc.getMap('meta')
      if (meta.get('schemaVersion') !== 2) throw new ApiError(404, 'Map not found')
      if (write && meta.get('viewOnly')) throw new ApiError(403, 'This map is read-only')
      const result = await action(req, doc, (change) => commit(doc, provider, change))
      res.json(result)
    } catch (error) {
      if (!error.status) console.error('Map API error:', error)
      res.status(error.status || 500).json({ error: error.message })
    } finally {
      connection?.provider.destroy()
      connection?.doc.destroy()
    }
  }

  router.get(
    '/:room',
    handle(false, (req, doc) => {
      const meta = doc.getMap('meta')
      return {
        room: req.params.room.toUpperCase(),
        title: meta.get('title'),
        viewOnly: meta.get('viewOnly') || false,
        version: meta.get('version') ?? null,
        schemaVersion: meta.get('schemaVersion'),
        background: meta.get('settings')?.background,
        attributeTitles: meta.get('attributeTitles') || {},
        nodes: [...doc.getMap('nodes')].map(([id, n]) => ({ id, label: n.label, x: n.x, y: n.y })),
        edges: [...doc.getMap('edges')].map(([id, e]) => ({
          id,
          source: e.source,
          target: e.target,
          label: e.label,
        })),
      }
    })
  )
  router.patch(
    '/:room',
    handle(true, async (req, doc, save) => {
      const update = req.body?.update
      fields(update, new Set(['title', 'background']), 'update')
      for (const [key, value] of Object.entries(update)) {
        if (typeof value !== 'string') throw new ApiError(400, `${key} must be a string`)
      }
      const meta = doc.getMap('meta')
      await save(() => {
        if ('title' in update) meta.set('title', update.title)
        if ('background' in update) {
          meta.set('settings', { ...meta.get('settings'), background: update.background })
        }
      })
      return {
        room: req.params.room.toUpperCase(),
        title: meta.get('title'),
        background: meta.get('settings')?.background,
      }
    })
  )
  router.get(
    '/:room/allFactorsAndLinks',
    handle(false, (req, doc) => ({
      factors: [...doc.getMap('nodes')].map(([id, value]) => record(id, value)),
      links: [...doc.getMap('edges')].map(([id, value]) => record(id, value)),
    }))
  )

  for (const [path, mapName, type, allowed] of [
    ['factor', 'nodes', 'Factor', FACTOR_FIELDS],
    ['link', 'edges', 'Link', LINK_FIELDS],
  ]) {
    const route = `/:room/${path}/:id`
    router.get(
      route,
      handle(false, (req, doc) =>
        record(req.params.id, existing(doc.getMap(mapName), req.params.id, type))
      )
    )
    router.post(
      route,
      handle(true, async (req, doc, save) => {
        const spec = req.body?.spec
        fields(spec, allowed, 'spec')
        const id = req.params.id
        if (['nodes', 'edges', 'regions'].some((name) => doc.getMap(name).has(id))) {
          throw new ApiError(409, 'An element with this ID already exists')
        }
        if (path === 'factor' && (typeof spec.label !== 'string' || !spec.label.trim())) {
          throw new ApiError(400, 'A factor label is required')
        }
        const stamp = { time: Date.now(), user: 'API' }
        const value = {
          ...(path === 'factor' ? { x: 0, y: 0, style: 'group0' } : { style: 'edge0' }),
          ...spec,
          created: stamp,
          modified: stamp,
        }
        validateRecord(doc, value, path === 'factor' ? 'node' : 'edge')
        if (spec.overrides) value.overrides = mergeCss({}, spec.overrides)
        if (path === 'link') validateLink(doc, value, id)
        await save(() => doc.getMap(mapName).set(id, value))
        return record(id, value)
      })
    )
    router.patch(
      route,
      handle(true, async (req, doc, save) => {
        const update = req.body?.update
        fields(update, allowed, 'update')
        const id = req.params.id
        const old = existing(doc.getMap(mapName), id, type)
        validateRecord(doc, update, path === 'factor' ? 'node' : 'edge')
        const value = { ...old, ...update, modified: { time: Date.now(), user: 'API' } }
        if (update.overrides) value.overrides = mergeCss(old.overrides, update.overrides)
        if (path === 'link') validateLink(doc, value, id)
        await save(() => doc.getMap(mapName).set(id, value))
        return record(id, value)
      })
    )
    router.delete(
      route,
      handle(true, async (req, doc, save) => {
        existing(doc.getMap(mapName), req.params.id, type)
        await save(() =>
          path === 'factor'
            ? removeFactor(doc, req.params.id)
            : doc.getMap(mapName).delete(req.params.id)
        )
        return { message: `${type} deleted` }
      })
    )
  }

  router.get(
    '/:room/styles',
    handle(false, (req, doc) => [...doc.getMap('styles')])
  )
  router.get(
    '/:room/styles/:id',
    handle(false, (req, doc) => [
      req.params.id,
      existing(doc.getMap('styles'), req.params.id, 'Style'),
    ])
  )
  router.patch(
    '/:room/styles/:id',
    handle(true, async (req, doc, save) => {
      const update = req.body?.update
      fields(update, new Set(['name', 'css']), 'update')
      if ('name' in update && typeof update.name !== 'string') {
        throw new ApiError(400, 'name must be a string')
      }
      if ('css' in update) validateCss(update.css)
      const styles = doc.getMap('styles')
      const old = existing(styles, req.params.id, 'Style')
      const value = { ...old, ...update }
      if (update.css) value.css = mergeCss(old.css, update.css)
      await save(() => styles.set(req.params.id, value))
      return [req.params.id, value]
    })
  )
  return router
}
