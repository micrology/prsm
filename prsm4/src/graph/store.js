/*********************************************************************************************

PRSM Participatory System Mapper

Copyright (c) [2022] Nigel Gilbert email: prsm@prsm.uk
This software is licenced under the PolyForm Noncommercial License 1.0.0
<https://polyformproject.org/licenses/noncommercial/1.0.0>
See the file LICENSE.md for details.

Stores and updates shared map data.
********************************************************************************************/

/* ****************************************************************************************
store.js: the Yjs document holding a PRSM map (schema v2). Everything the user can change is
written here; the Cytoscape graph is only ever updated from this store (see binding.js),
apart from node positions while a node is being dragged.
**************************************************************************************** */
import * as Y from 'yjs'
import { collectionMembers, regionBounds, validateRegions } from './regions-model.js'

export const LOCAL = 'local'
const LOAD = 'load'
const SCHEMA_VERSION = 2

/**
 * Split a record map entry into the form used in files (id included)
 * @param {Y.Map} ymap
 * @returns {Array<object>}
 */
function toRecords(ymap) {
  return [...ymap.entries()].map(([id, rec]) => ({ id, ...rec }))
}

/**
 * Validate archived cluster records before replacing a map.
 * @param {*} archive Archived clusters from a PRSM file.
 * @returns {void}
 */
export function validateClusterArchive(archive) {
  if (archive === undefined) return
  if (!Array.isArray(archive)) throw new Error('Invalid cluster archive')
  const ids = new Set()
  for (const entry of archive) {
    if (
      !entry ||
      typeof entry.id !== 'string' ||
      !entry.id ||
      ids.has(entry.id) ||
      !entry.record ||
      typeof entry.record !== 'object' ||
      Array.isArray(entry.record) ||
      !entry.record.cluster ||
      typeof entry.record.cluster !== 'object' ||
      Array.isArray(entry.record.cluster) ||
      !Array.isArray(entry.members) ||
      entry.members.some((id) => typeof id !== 'string' || !id) ||
      new Set(entry.members).size !== entry.members.length
    ) {
      throw new Error('Invalid cluster archive')
    }
    ids.add(entry.id)
  }
}

/**
 * A map held in a Yjs document
 */
export class MapStore {
  /**
   * Create a store for a shared map.
   * @param {Y.Doc} [doc] Document to use; a new document is created by default.
   * @param {string} [appVersion] Version of the application using this store.
   */
  constructor(doc = new Y.Doc(), appVersion) {
    this.doc = doc
    this.appVersion = appVersion
    this.meta = doc.getMap('meta')
    this.nodes = doc.getMap('nodes')
    this.edges = doc.getMap('edges')
    this.regions = doc.getMap('regions')
    this.styles = doc.getMap('styles')
    this.clusterArchive = doc.getMap('clusterArchive')
    this.history = doc.getArray('history')
    this.userName = ''
    this.undoManager = new Y.UndoManager(
      [this.nodes, this.edges, this.styles, this.regions, this.clusterArchive, this.meta],
      {
        trackedOrigins: new Set([LOCAL]),
        captureTimeout: 400,
        captureTransaction: (transaction) => {
          const metaKeys = transaction.changed.get(this.meta)
          return (
            !metaKeys ||
            metaKeys.has('attributeTitles') ||
            [this.nodes, this.edges, this.styles, this.regions, this.clusterArchive].some((map) =>
              transaction.changed.has(map)
            )
          )
        },
      }
    )
  }

  /**
   * Apply changes as a single transaction.
   * @param {function} fn changes to make in one transaction (one undo step)
   * @param {string} [origin] Origin recorded for the transaction.
   * @returns {void}
   */
  transact(fn, origin = LOCAL) {
    if (this.meta.get('viewOnly')) throw new Error('This map is read-only')
    this.doc.transact(fn, origin)
  }

  /**
   * Record the current application version on a writable map.
   * @returns {void}
   */
  updateAppVersion() {
    if (!this.appVersion || this.meta.get('viewOnly')) return
    if (this.meta.get('version') === this.appVersion) return
    this.transact(() => this.meta.set('version', this.appVersion))
  }

  /**
   * Replace the content of the document with a v2 file (not undoable)
   * @param {object} file v2 file object, as produced by legacyToV2()
   * @param {{replaceHistory?: boolean}} [options] whether to replace the shared history
   * @returns {void}
   */
  loadFile(file, { replaceHistory = false } = {}) {
    validateClusterArchive(file.clusterArchive)
    validateRegions(
      file.regions === undefined ? [] : file.regions,
      [...file.nodes, ...file.edges].map((rec) => rec.id),
      file.nodes.filter((rec) => !rec.cluster).map((rec) => rec.id)
    )
    this.transact(() => {
      for (const m of [this.nodes, this.edges, this.styles, this.regions, this.clusterArchive]) {
        m.clear()
      }
      this.meta.clear()
      for (const [k, v] of Object.entries(file.meta)) this.meta.set(k, v)
      this.meta.set('schemaVersion', SCHEMA_VERSION)
      if (this.appVersion) this.meta.set('version', this.appVersion)
      for (const [id, st] of Object.entries(file.styles)) this.styles.set(id, st)
      for (const { id, ...rec } of file.nodes) this.nodes.set(id, rec)
      for (const { id, ...rec } of file.edges) this.edges.set(id, rec)
      for (const { id, ...rec } of file.regions ?? []) this.regions.set(id, rec)
      for (const { id, ...rec } of file.clusterArchive ?? []) this.clusterArchive.set(id, rec)
      if (replaceHistory) {
        this.history.delete(0, this.history.length)
        if (file.history?.length) this.history.push(file.history)
      }
    }, LOAD)
    this.undoManager.clear()
  }

  /**
   * Create a file representation of the current map.
   * @returns {object} the map as a v2 file object
   */
  toFile() {
    return {
      format: 'prsm',
      schemaVersion: SCHEMA_VERSION,
      saved: new Date().toISOString(),
      meta: {
        ...Object.fromEntries(this.meta.entries()),
        ...(this.appVersion && { version: this.appVersion }),
      },
      styles: Object.fromEntries(this.styles.entries()),
      nodes: toRecords(this.nodes),
      edges: toRecords(this.edges),
      ...(this.clusterArchive.size && { clusterArchive: toRecords(this.clusterArchive) }),
      regions: toRecords(this.regions).flatMap((record) => {
        if (record.kind !== 'collection') return [record]
        // Keep unresolved shared claims for undo or late synchronization, but not in saved files.
        const memberIds = collectionMembers(record, this.nodes)
        return memberIds.length ? [{ ...record, memberIds }] : []
      }),
    }
  }

  /**
   * Create a timestamp identifying the current user.
   * @returns {{time:number,user:string}} The created or modified fields.
   */
  stamp() {
    return { time: Date.now(), user: this.userName }
  }

  /**
   * Add a factor
   * @param {object} rec node record without id
   * @returns {string} the new id
   */
  addNode(rec) {
    const id = crypto.randomUUID()
    const now = this.stamp()
    this.transact(() => this.nodes.set(id, { created: now, modified: now, ...rec }))
    return id
  }

  /**
   * Add a drawing object to the shared map.
   * @param {object} rec Region record without id.
   * @returns {string} New region id.
   */
  addRegion(rec) {
    if (rec.kind === 'collection') {
      const clusterMode = this.meta.get('settings')?.cluster
      if (
        (clusterMode && clusterMode !== 'none') ||
        [...this.nodes.values()].some((n) => n.cluster || n.inCluster)
      ) {
        throw new Error('Remove clustering before creating a Collection')
      }
      if (!Array.isArray(rec.memberIds)) throw new Error('Invalid Collection membership')
      if (!rec.memberIds.length) throw new Error('No factors in the Collection')
      const used = new Set(
        [...this.regions.values()].flatMap((region) =>
          region.kind === 'collection' ? region.memberIds : []
        )
      )
      const conflicts = rec.memberIds.filter((id) => used.has(id))
      if (conflicts.length) {
        const labels = conflicts.map((id) => {
          const label = this.nodes.get(id)?.label
          return typeof label === 'string' ? label.replace(/\s+/g, ' ').trim() || id : id
        })
        const subject = conflicts.length === 1 ? 'factor' : 'factors'
        const verb = conflicts.length === 1 ? 'is' : 'are'
        throw new Error(`The ${subject} ${labels.join(', ')} ${verb} already in a Collection`)
      }
      if (
        new Set(rec.memberIds).size !== rec.memberIds.length ||
        rec.memberIds.some((id) => !this.nodes.has(id) || this.nodes.get(id).cluster)
      ) {
        throw new Error('Invalid Collection membership')
      }
    }
    const id = crypto.randomUUID()
    const now = this.stamp()
    this.undoManager.stopCapturing()
    this.transact(() => this.regions.set(id, { created: now, modified: now, ...rec }))
    this.undoManager.stopCapturing()
    return id
  }

  /**
   * Update a drawing object.
   * @param {string} id Region id.
   * @param {object} patch Fields to change.
   * @returns {void}
   */
  updateRegion(id, patch) {
    this.undoManager.stopCapturing()
    this.update('regions', id, patch)
    this.undoManager.stopCapturing()
  }

  /**
   * Move drawing objects and the members of any selected groups.
   * @param {Object<string,{x:number,y:number}>} positions Desired centres by region id.
   * @returns {void}
   */
  moveRegions(positions) {
    if (Object.keys(positions).some((id) => this.regions.get(id)?.kind === 'collection')) {
      throw new Error('Collections cannot be moved')
    }
    const shifts = new Map()
    for (const [id, pos] of Object.entries(positions)) {
      const rec = this.regions.get(id)
      if (!rec) continue
      const shift = { x: pos.x - rec.x, y: pos.y - rec.y }
      shifts.set(id, shift)
    }
    for (const [id, shift] of [...shifts]) {
      const rec = this.regions.get(id)
      if (rec.kind === 'group') for (const member of rec.memberIds) shifts.set(member, shift)
    }
    this.transact(() => {
      for (const [id, shift] of shifts) {
        const rec = this.regions.get(id)
        if (!rec) continue
        const patch = { x: rec.x + shift.x, y: rec.y + shift.y, modified: this.stamp() }
        if (rec.kind === 'line') {
          Object.assign(patch, {
            x1: rec.x1 + shift.x,
            y1: rec.y1 + shift.y,
            x2: rec.x2 + shift.x,
            y2: rec.y2 + shift.y,
          })
        }
        this.regions.set(id, { ...rec, ...patch })
      }
      for (const [id, rec] of this.regions) {
        if (rec.kind !== 'group' || !rec.memberIds.some((member) => shifts.has(member))) continue
        const members = rec.memberIds.map((member) => this.regions.get(member)).filter(Boolean)
        if (members.length) this.regions.set(id, { ...rec, ...regionBounds(members) })
      }
    })
  }

  /**
   * Apply a completed drawing resize in one undoable transaction.
   * @param {Object<string,object>} patches Geometry changes by region id.
   * @returns {void}
   */
  resizeRegions(patches) {
    for (const id of Object.keys(patches)) {
      if (!this.regions.has(id)) throw new Error('Drawing object no longer exists')
      if (this.regions.get(id).kind === 'collection') {
        throw new Error('Collections cannot be resized')
      }
    }
    this.undoManager.stopCapturing()
    this.transact(() => {
      const modified = this.stamp()
      for (const [id, patch] of Object.entries(patches)) {
        this.regions.set(id, { ...this.regions.get(id), ...patch, modified })
      }
    })
    this.undoManager.stopCapturing()
  }

  /**
   * Delete regions; deleting a group also deletes its members.
   * @param {Array<string>} ids Selected region ids.
   * @returns {void}
   */
  removeRegions(ids) {
    const gone = new Set(ids)
    for (const id of ids) {
      const rec = this.regions.get(id)
      if (rec?.kind === 'group') rec.memberIds.forEach((member) => gone.add(member))
    }
    this.undoManager.stopCapturing()
    this.transact(() => {
      for (const [id, rec] of this.regions) {
        if (rec.kind !== 'group' || gone.has(id)) continue
        const memberIds = rec.memberIds.filter((member) => !gone.has(member))
        if (memberIds.length === rec.memberIds.length) continue
        if (memberIds.length < 2) this.regions.delete(id)
        else {
          this.regions.set(id, {
            ...rec,
            memberIds,
            ...regionBounds(memberIds.map((member) => this.regions.get(member)).filter(Boolean)),
          })
        }
      }
      for (const id of gone) this.regions.delete(id)
    })
    this.undoManager.stopCapturing()
  }

  /**
   * Group ungrouped drawing objects in one transaction.
   * @param {Array<string>} ids Region ids.
   * @param {Object<string,{width:number,height:number}>} [measured] Dimensions for text without stored bounds.
   * @returns {string} New group id.
   */
  groupRegions(ids, measured = {}) {
    const members = [...new Set(ids)]
    const grouped = new Set(
      [...this.regions.values()].flatMap((rec) => (rec.kind === 'group' ? rec.memberIds : []))
    )
    if (
      members.length < 2 ||
      members.some(
        (id) =>
          !this.regions.has(id) ||
          grouped.has(id) ||
          ['group', 'collection'].includes(this.regions.get(id).kind)
      )
    ) {
      throw new Error('Select at least two ungrouped drawing objects')
    }
    const records = members.map((id) => {
      const rec = this.regions.get(id)
      const size = measured[id]
      if (rec.kind !== 'text' || !size || (rec.width != null && rec.height != null)) return rec
      return { ...rec, width: rec.width ?? size.width, height: rec.height ?? size.height }
    })
    const id = crypto.randomUUID()
    const now = this.stamp()
    this.undoManager.stopCapturing()
    this.transact(() => {
      members.forEach((member, index) => {
        if (records[index] !== this.regions.get(member)) this.regions.set(member, records[index])
      })
      this.regions.set(id, {
        created: now,
        modified: now,
        kind: 'group',
        memberIds: members,
        ...regionBounds(records),
        rotation: 0,
        zIndex: Math.max(...records.map((rec) => rec.zIndex ?? 0)),
      })
    })
    this.undoManager.stopCapturing()
    return id
  }

  /**
   * Remove a group without deleting its members.
   * @param {string} id Group id.
   * @returns {void}
   */
  ungroupRegion(id) {
    if (this.regions.get(id)?.kind !== 'group') throw new Error('Select a drawing group')
    this.undoManager.stopCapturing()
    this.transact(() => this.regions.delete(id))
    this.undoManager.stopCapturing()
  }

  /**
   * Move a drawing object to the front or back of the drawing layer.
   * @param {string} id Region id.
   * @param {'front'|'back'} direction Desired stacking position.
   * @returns {void}
   */
  setRegionZOrder(id, direction) {
    if (!['front', 'back'].includes(direction)) throw new Error('Invalid drawing order')
    const region = this.regions.get(id)
    if (!region) throw new Error('Drawing object not found')
    const members = region.kind === 'group' ? [...region.memberIds] : [id]
    members.sort((a, b) => (this.regions.get(a).zIndex ?? 0) - (this.regions.get(b).zIndex ?? 0))
    const values = [...this.regions.values()].map((rec) => rec.zIndex ?? 0)
    const start =
      direction === 'front' ? Math.max(...values) + 1 : Math.min(...values) - members.length
    this.undoManager.stopCapturing()
    this.transact(() => {
      members.forEach((member, index) => {
        const rec = this.regions.get(member)
        this.regions.set(member, { ...rec, zIndex: start + index, modified: this.stamp() })
      })
      if (region.kind === 'group') {
        this.regions.set(id, {
          ...region,
          zIndex: start + members.length - 1,
          modified: this.stamp(),
        })
      }
    })
    this.undoManager.stopCapturing()
  }

  /**
   * Add a link
   * @param {object} rec edge record without id; source and target are node ids
   * @returns {string|null} the new id, or null if the link is not allowed
   */
  addEdge(rec) {
    if (!this.canLink(rec.source, rec.target)) return null
    const id = crypto.randomUUID()
    const now = this.stamp()
    this.transact(() => this.edges.set(id, { created: now, modified: now, ...rec }))
    return id
  }

  /**
   * A link is allowed between two existing, different factors if there isn't one already
   * @param {string} source node id
   * @param {string} target node id
   * @param {boolean} [allowExisting] permit an existing link for gesture preview
   * @returns {boolean}
   */
  canLink(source, target, allowExisting = false) {
    if (source === target || !this.nodes.has(source) || !this.nodes.has(target)) return false
    if (this.nodes.get(source).cluster || this.nodes.get(target).cluster) return false
    if (allowExisting) return true
    for (const e of this.edges.values()) {
      if (e.source === source && e.target === target) return false
    }
    return true
  }

  /**
   * Change some properties of a node or edge
   * @param {'nodes'|'edges'|'regions'} kind
   * @param {string} id
   * @param {object} patch properties to set (undefined values delete the property)
   * @returns {void}
   */
  update(kind, id, patch) {
    const ymap = this[kind]
    const old = ymap.get(id)
    if (!old) return
    const rec = { ...old, ...patch, modified: this.stamp() }
    for (const k of Object.keys(rec)) if (rec[k] === undefined) delete rec[k]
    this.transact(() => ymap.set(id, rec))
  }

  /**
   * Record the new positions of nodes after a drag
   * @param {Object<string,{x:number,y:number}>} positions by node id
   * @returns {void}
   */
  moveNodes(positions) {
    this.transact(() => {
      for (const [id, { x, y }] of Object.entries(positions)) {
        const old = this.nodes.get(id)
        if (old) this.nodes.set(id, { ...old, x, y })
      }
    })
  }

  /**
   * Delete nodes and edges, together with the edges attached to the deleted nodes
   * @param {Array<string>} nodeIds IDs of factors to delete.
   * @param {Array<string>} [edgeIds] IDs of additional links to delete.
   * @returns {void}
   */
  remove(nodeIds, edgeIds = []) {
    const gone = new Set(nodeIds)
    this.transact(() => {
      for (const [id, e] of this.edges.entries()) {
        if (gone.has(e.source) || gone.has(e.target)) this.edges.delete(id)
      }
      this.freeMembers(gone)
      for (const [id, rec] of this.regions) {
        if (rec.kind !== 'collection') continue
        const memberIds = rec.memberIds.filter((member) => !gone.has(member))
        if (memberIds.length === rec.memberIds.length) continue
        if (memberIds.length) this.regions.set(id, { ...rec, memberIds })
        else this.regions.delete(id)
      }
      for (const id of edgeIds) this.edges.delete(id)
      for (const id of nodeIds) this.nodes.delete(id)
    })
  }

  /**
   * Members of deleted clusters become ordinary factors again
   * @param {Set<string>} gone ids of nodes being deleted
   * @returns {void}
   */
  freeMembers(gone) {
    for (const [id, rec] of this.nodes.entries()) {
      if (!gone.has(rec.inCluster) || gone.has(id)) continue
      const { inCluster, ...rest } = rec
      this.nodes.set(id, rest)
    }
  }

  /**
   * Change one of the map-wide settings
   * @param {string} key Setting name.
   * @param {*} value New setting value.
   * @returns {void}
   */
  setSetting(key, value) {
    this.transact(() => this.meta.set('settings', { ...this.meta.get('settings'), [key]: value }))
  }

  /**
   * Replace a style definition
   * @param {string} id style id (e.g. group3)
   * @param {{kind:string,name:string,css:object}} style
   * @returns {void}
   */
  setStyle(id, style) {
    this.transact(() => this.styles.set(id, style))
  }

  /**
   * Get the user-defined attribute titles.
   * @returns {object} Titles by field (att1, att2...); deleted ones are '*deleted*'.
   */
  attributeTitles() {
    return this.meta.get('attributeTitles') ?? {}
  }

  /**
   * Add a user-defined attribute (a column in the table)
   * @returns {string} the field name, e.g. att3
   */
  addAttribute() {
    const titles = this.attributeTitles()
    const n = Object.keys(titles).length + 1
    this.undoManager.stopCapturing()
    this.transact(() => this.meta.set('attributeTitles', { ...titles, [`att${n}`]: `Att ${n}` }))
    this.undoManager.stopCapturing()
    return `att${n}`
  }

  /**
   * Rename an attribute, or delete it (title '*deleted*'; the values stay in the records)
   * @param {string} field Attribute field.
   * @param {string} title New title, or '*deleted*' to remove it.
   * @returns {void}
   */
  setAttributeTitle(field, title) {
    this.undoManager.stopCapturing()
    this.transact(() =>
      this.meta.set('attributeTitles', { ...this.attributeTitles(), [field]: title })
    )
    this.undoManager.stopCapturing()
  }

  /**
   * Add a new style
   * @param {'node'|'edge'} kind
   * @param {string} name
   * @param {object} css Cytoscape style properties
   * @returns {string} the id of the new style
   */
  addStyle(kind, name, css) {
    const id = `${kind === 'node' ? 'group' : 'edge'}${crypto.randomUUID().slice(0, 8)}`
    this.setStyle(id, { kind, name, css })
    return id
  }

  /**
   * Delete a style; elements that used it get another style
   * @param {string} id style to delete
   * @param {string} replacement id of the style the elements should use instead
   * @returns {void}
   */
  deleteStyle(id, replacement) {
    const kind = this.styles.get(id)?.kind
    if (!kind || id === `${kind}Base`) return
    this.transact(() => {
      const ymap = kind === 'node' ? this.nodes : this.edges
      for (const [key, rec] of ymap.entries()) {
        if (rec.style === id) ymap.set(key, { ...rec, style: replacement })
      }
      this.styles.delete(id)
    })
  }

  /**
   * Set the style of several nodes or edges in one undo step
   * @param {'nodes'|'edges'} kind
   * @param {Array<string>} ids
   * @param {string} style style id
   * @param {boolean} [clearOverrides] Whether to remove individual styling and factor size.
   * @returns {void}
   */
  setElementStyle(kind, ids, style, clearOverrides = false) {
    this.transact(() => {
      for (const id of ids) {
        const patch = { style }
        if (clearOverrides) {
          patch.overrides = undefined
          if (kind === 'nodes') patch.value = undefined
          if (kind === 'edges') patch.curve = undefined
        }
        this.update(kind, id, patch)
      }
    })
  }

  /**
   * Change the per-element style overrides of several nodes or edges
   * @param {'nodes'|'edges'} kind
   * @param {Array<string>} ids
   * @param {object|null} patch properties to add (undefined deletes one); null clears all overrides
   * @returns {void}
   */
  setOverrides(kind, ids, patch) {
    this.transact(() => {
      for (const id of ids) {
        const rec = this[kind].get(id)
        if (!rec) continue
        const merged = patch ? { ...rec.overrides, ...patch } : {}
        for (const k of Object.keys(merged)) if (merged[k] === undefined) delete merged[k]
        this.update(kind, id, { overrides: Object.keys(merged).length ? merged : undefined })
      }
    })
  }

  /**
   * Undo the latest local map edit.
   * @returns {void}
   */
  undo() {
    if (this.meta.get('viewOnly')) throw new Error('This map is read-only')
    this.undoManager.undo()
  }

  /**
   * Redo the latest undone local map edit.
   * @returns {void}
   */
  redo() {
    if (this.meta.get('viewOnly')) throw new Error('This map is read-only')
    this.undoManager.redo()
  }
}
