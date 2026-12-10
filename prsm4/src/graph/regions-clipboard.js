/*********************************************************************************************
PRSM Participatory System Mapper

Copyright (c) [2022] Nigel Gilbert email: prsm@prsm.uk
This software is licenced under the PolyForm Noncommercial License 1.0.0
<https://polyformproject.org/licenses/noncommercial/1.0.0>
See the file LICENSE.md for details.

Copies and pastes background drawing objects.
********************************************************************************************/
import { validateRegions } from './regions-model.js'

const FORMAT = 'prsm4-drawing-selection'
const OFFSET = 40

/**
 * Collect selected regions and the members of selected groups.
 * @param {import('./store.js').MapStore} store Shared map.
 * @param {string[]} selected Region IDs.
 * @returns {object} Portable selection.
 */
export function copyRegions(store, selected) {
  const ids = new Set(selected)
  for (const id of selected) {
    const region = store.regions.get(id)
    if (!region) throw new Error('Drawing object no longer exists')
    if (region.kind === 'collection') throw new Error('Collections cannot be copied')
    if (region.kind === 'group') region.memberIds.forEach((member) => ids.add(member))
  }
  if (!ids.size) throw new Error('Select drawing objects to copy')
  const regions = [...ids].map((id) => ({ id, ...store.regions.get(id) }))
  validateRegions(regions)
  return { format: FORMAT, version: 1, regions }
}

/**
 * Paste a selection, assigning new IDs and offsetting its geometry.
 * @param {import('./store.js').MapStore} store Destination map.
 * @param {object} data Clipboard contents.
 * @returns {string[]} New IDs excluding group members.
 */
export function pasteRegions(store, data) {
  if (!data || data.format !== FORMAT || data.version !== 1) {
    throw new Error('Invalid drawing clipboard contents')
  }
  validateRegions(data.regions)
  if (!data.regions.length) throw new Error('No drawing objects to paste')
  const ids = new Map(data.regions.map(({ id }) => [id, crypto.randomUUID()]))
  const members = new Set(
    data.regions.flatMap((rec) => (rec.kind === 'group' ? rec.memberIds : []))
  )
  const now = store.stamp()
  store.undoManager.stopCapturing()
  store.transact(() => {
    for (const { id, ...rec } of data.regions) {
      const copy = { ...rec, x: rec.x + OFFSET, y: rec.y + OFFSET, created: now, modified: now }
      if (rec.kind === 'group') copy.memberIds = rec.memberIds.map((member) => ids.get(member))
      if (rec.kind === 'line') {
        copy.x1 += OFFSET
        copy.y1 += OFFSET
        copy.x2 += OFFSET
        copy.y2 += OFFSET
      }
      store.regions.set(ids.get(id), copy)
    }
  })
  store.undoManager.stopCapturing()
  return data.regions.filter(({ id }) => !members.has(id)).map(({ id }) => ids.get(id))
}

/**
 * Identify drawing clipboard content.
 * @param {*} data Parsed clipboard data.
 * @returns {boolean} Whether it belongs to the drawing layer.
 */
export function isDrawingClipboard(data) {
  return data?.format === FORMAT
}
