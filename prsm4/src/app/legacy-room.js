/*********************************************************************************************
PRSM Participatory System Mapper

Copyright (c) [2022] Nigel Gilbert email: prsm@prsm.uk
This software is licenced under the PolyForm Noncommercial License 1.0.0
<https://polyformproject.org/licenses/noncommercial/1.0.0>
See the file LICENSE.md for details.

Reads an old room without editing its Yjs document.
********************************************************************************************/
import * as Y from 'yjs'
import { WebsocketProvider } from 'y-websocket'
import { readMapFile } from './map-file.js'

const TIMEOUT_MS = 10000

/**
 * Check whether a PRSM 4 room contains any map data.
 * @param {import('../graph/store.js').MapStore} store Shared map.
 * @returns {boolean} Whether initialization would replace existing data.
 */
export function roomHasData(store) {
  return (
    [store.meta, store.nodes, store.edges, store.styles, store.regions].some((map) => map.size) ||
    store.history.length > 0
  )
}

/**
 * Convert a legacy shared document through the normal file import path.
 * @param {Y.Doc} doc Legacy room.
 * @returns {{file:object,warnings:string[]}|null} Imported map, or null for an empty room.
 */
export function legacyRoomSnapshot(doc) {
  const nodes = doc.getMap('nodes')
  const edges = doc.getMap('edges')
  const network = doc.getMap('network')
  const samples = doc.getMap('samples')
  const drawing = doc.getMap('drawing')
  const history = doc.getArray('history')
  const points = doc.getArray('points')
  for (const [kind, records] of [
    ['factor', nodes],
    ['link', edges],
  ]) {
    if (
      [...records.values()].some(
        (record) => !record || typeof record !== 'object' || Array.isArray(record)
      )
    ) {
      throw new Error(`The legacy map contains an invalid ${kind} record and cannot be migrated`)
    }
  }
  if (
    ![nodes, edges, network, samples, drawing].some((map) => map.size) &&
    !history.length &&
    !points.length
  ) {
    return null
  }
  const styles = { nodes: {}, edges: {} }
  for (const [id, sample] of samples) {
    if (sample?.node) styles.nodes[id] = sample.node
    if (sample?.edge) styles.edges[id] = sample.edge
  }
  const net = network.toJSON()
  const legacy = {
    nodes: [...nodes.entries()]
      .filter(([, rec]) => !rec?.dummy && !rec?.isCluster)
      .map(([id, rec]) => ({ ...rec, id: rec.id ?? id })),
    edges: [...edges.entries()]
      .filter(([, rec]) => !rec?.dummy && !rec?.isClusterEdge)
      .map(([id, rec]) => ({ ...rec, id: rec.id ?? id })),
    mapTitle: net.mapTitle,
    description: net.mapDescription,
    attributeTitles: net.attributeTitles,
    buttons: net,
    styles,
    background: drawing.toJSON(),
    underlay: points.toArray(),
    history: history.toArray(),
  }
  const result = readMapFile(JSON.stringify(legacy))
  const invalidPositions = legacy.nodes.filter((node) =>
    [node.x, node.y].some((value) => typeof value === 'number' && !Number.isFinite(value))
  ).length
  if (invalidPositions) {
    result.warnings.push(
      `${invalidPositions} legacy factor${invalidPositions === 1 ? '' : 's'} had invalid coordinates; affected coordinates were set to zero`
    )
  }
  if (net.viewOnly) result.file.meta.viewOnly = true
  return result
}

/**
 * Read the legacy document with the same room ID, disconnecting after synchronization.
 * @param {string} server WebSocket server URL.
 * @param {string} room Room ID.
 * @param {object} [providerOptions] WebSocket provider options.
 * @returns {Promise<{file:object,warnings:string[]}|null>} Imported map, or null.
 */
export async function readLegacyRoom(server, room, providerOptions = {}) {
  const doc = new Y.Doc()
  const provider = new WebsocketProvider(server, `prsm${room}`, doc, providerOptions)
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        provider.off('sync', onSync)
        reject(new Error('Timed out checking the legacy room'))
      }, TIMEOUT_MS)
      /**
       * Finish waiting after the initial synchronization.
       * @param {boolean} synced Whether synchronization completed.
       * @returns {void}
       */
      const onSync = (synced) => {
        if (!synced) return
        clearTimeout(timer)
        provider.off('sync', onSync)
        resolve()
      }
      if (provider.synced) onSync(true)
      else provider.on('sync', onSync)
    })
    return legacyRoomSnapshot(doc)
  } finally {
    provider.destroy()
    doc.destroy()
  }
}
