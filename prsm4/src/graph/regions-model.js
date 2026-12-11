/*********************************************************************************************
PRSM Participatory System Mapper

Copyright (c) [2022] Nigel Gilbert email: prsm@prsm.uk
This software is licenced under the PolyForm Noncommercial License 1.0.0
<https://polyformproject.org/licenses/noncommercial/1.0.0>
See the file LICENSE.md for details.

Pure helpers for background drawing records.
********************************************************************************************/

/**
 * Apply the legacy convention that a pure white fill is transparent.
 * @param {string} color CSS colour.
 * @returns {string} The stored colour.
 */
export function regionFill(color) {
  const value = color.trim().toLowerCase()
  if (/^#(?:fff|ffffff)$/.test(value) || /^rgb\(\s*255\s*,\s*255\s*,\s*255\s*\)$/.test(value)) {
    return 'rgba(0,0,0,0)'
  }
  return color
}

/**
 * Find the bounds of drawing records in model coordinates.
 * @param {Array<object>} records Records to enclose.
 * @returns {{x:number,y:number,width:number,height:number}|null} Bounds, or null if empty.
 */
export function regionBounds(records) {
  if (!records.length) return null
  const left = Math.min(...records.map((r) => r.x - (r.width ?? 0) / 2))
  const right = Math.max(...records.map((r) => r.x + (r.width ?? 0) / 2))
  const top = Math.min(...records.map((r) => r.y - (r.height ?? 0) / 2))
  const bottom = Math.max(...records.map((r) => r.y + (r.height ?? 0) / 2))
  return { x: (left + right) / 2, y: (top + bottom) / 2, width: right - left, height: bottom - top }
}

/**
 * Find the surviving factor members of a Collection.
 * @param {object} record Collection record.
 * @param {object} nodes Shared factor map.
 * @returns {string[]} Existing factor IDs.
 */
export function collectionMembers(record, nodes) {
  return record.memberIds.filter((id) => nodes.has(id) && !nodes.get(id).cluster)
}

/**
 * Check whether any Collection currently has factors.
 * @param {object} regions Shared drawing map.
 * @param {object} nodes Shared factor map.
 * @returns {boolean} Whether a Collection has a surviving member.
 */
export function hasCollections(regions, nodes) {
  return [...regions.values()].some(
    (rec) => rec.kind === 'collection' && collectionMembers(rec, nodes).length > 0
  )
}

/**
 * Validate file records and group membership before replacing a map.
 * @param {Array<object>} records File records, including ids.
 * @param {Iterable<string>} occupied Factor and link ids.
 * @param {Iterable<string>} factors Factor ids.
 * @returns {void}
 * @throws {Error} If records or group memberships are invalid.
 */
export function validateRegions(records, occupied = [], factors = []) {
  if (!Array.isArray(records)) throw new Error('Invalid drawing objects')
  const ids = new Set(occupied)
  const factorIds = new Set(factors)
  const byId = new Map()
  for (const rec of records) {
    if (
      !rec ||
      typeof rec !== 'object' ||
      typeof rec.id !== 'string' ||
      !rec.id ||
      ids.has(rec.id) ||
      !['rect', 'ellipse', 'line', 'text', 'image', 'group', 'collection'].includes(rec.kind) ||
      !Number.isFinite(rec.x) ||
      !Number.isFinite(rec.y)
    ) {
      throw new Error('Invalid or duplicate drawing object')
    }
    if (
      ['width', 'height', 'rotation', 'strokeWidth'].some(
        (key) => rec[key] !== undefined && !Number.isFinite(rec[key])
      ) ||
      ['width', 'height', 'strokeWidth'].some((key) => rec[key] !== undefined && rec[key] < 0) ||
      (rec.label !== undefined && typeof rec.label !== 'string') ||
      (rec.zIndex !== undefined && !Number.isInteger(rec.zIndex)) ||
      (rec.kind === 'line' && ['x1', 'y1', 'x2', 'y2'].some((key) => !Number.isFinite(rec[key]))) ||
      (rec.kind === 'text' && typeof rec.text !== 'string') ||
      (rec.kind === 'image' &&
        (typeof rec.src !== 'string' || !/^data:image\/(?:png|jpeg|gif)[;,]/i.test(rec.src)))
    ) {
      throw new Error('Invalid drawing object geometry or content')
    }
    ids.add(rec.id)
    byId.set(rec.id, rec)
  }
  const grouped = new Set()
  for (const rec of records) {
    if (rec.kind !== 'group') continue
    if (!Array.isArray(rec.memberIds) || rec.memberIds.length < 2) {
      throw new Error('Invalid drawing group')
    }
    for (const id of rec.memberIds) {
      if (!byId.has(id) || ['group', 'collection'].includes(byId.get(id).kind) || grouped.has(id)) {
        throw new Error('Invalid drawing group membership')
      }
      grouped.add(id)
    }
  }
  for (const rec of records) {
    if (rec.kind !== 'collection') continue
    if (
      !Array.isArray(rec.memberIds) ||
      !rec.memberIds.length ||
      new Set(rec.memberIds).size !== rec.memberIds.length ||
      rec.memberIds.some((id) => !factorIds.has(id))
    ) {
      throw new Error('Invalid Collection membership')
    }
  }
}
