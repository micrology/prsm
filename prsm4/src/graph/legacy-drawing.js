/*********************************************************************************************
PRSM Participatory System Mapper

Copyright (c) [2022] Nigel Gilbert email: prsm@prsm.uk
This software is licenced under the PolyForm Noncommercial License 1.0.0
<https://polyformproject.org/licenses/noncommercial/1.0.0>
See the file LICENSE.md for details.

Converts legacy Fabric drawing records without importing Fabric.
********************************************************************************************/
import { regionBounds, regionFill } from './regions-model.js'

const IGNORED = new Set(['undos', 'redos', 'sequence', 'activeselection'])

/**
 * Decode the supported legacy object-map representations.
 * @param {object|string|Map|Array} value Legacy background.
 * @returns {Map<string,object>} Records by id.
 */
function drawingEntries(value) {
  if (typeof value === 'string') value = JSON.parse(value)
  if (value == null) return new Map()
  if (value instanceof Map) return new Map(value)
  if (Array.isArray(value)) {
    if (value.every((item) => Array.isArray(item) && item.length === 2)) return new Map(value)
    return new Map(value.map((item, index) => [String(item?.id ?? `legacy-${index}`), item]))
  }
  if (typeof value !== 'object') throw new Error('Invalid legacy background')
  if (Array.isArray(value.objects) && !value.type && !value.Type) {
    return drawingEntries(value.objects)
  }
  return new Map(Object.entries(value))
}

/**
 * Return a finite number, using a default when a legacy field is absent.
 * @param {*} value Legacy value.
 * @param {number} fallback Default.
 * @returns {number} Finite number.
 */
function number(value, fallback = 0) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

/**
 * Calculate an object's centre from Fabric origin and scaled dimensions.
 * @param {object} obj Fabric record.
 * @returns {{x:number,y:number,width:number,height:number}} Model geometry.
 */
function geometry(obj) {
  const width = Math.abs(number(obj.width, 2 * number(obj.radius)) * number(obj.scaleX, 1))
  const height = Math.abs(number(obj.height, 2 * number(obj.radius)) * number(obj.scaleY, 1))
  // Fabric's default origin is top-left; older PRSM records omit originX/originY.
  const originX = obj.originX ?? 'left'
  const originY = obj.originY ?? 'top'
  const dx = originX === 'center' ? 0 : originX === 'right' ? -width / 2 : width / 2
  const dy = originY === 'center' ? 0 : originY === 'bottom' ? -height / 2 : height / 2
  return { x: number(obj.left) + dx, y: number(obj.top) + dy, width, height }
}

/**
 * Convert one non-group Fabric record.
 * @param {string} id Object id.
 * @param {object} obj Fabric record.
 * @param {number} zIndex Stacking order.
 * @returns {object|null} Region, or null for unsupported records.
 */
function convertObject(id, obj, zIndex) {
  const type = String(obj.type ?? obj.Type ?? '').toLowerCase()
  const kind =
    { circle: 'ellipse', ellipse: 'ellipse', 'i-text': 'text', itext: 'text', textbox: 'text' }[
      type
    ] ?? type
  if (!['rect', 'ellipse', 'line', 'text', 'image'].includes(kind)) return null
  const box = geometry(obj)
  const rec = { id, kind, ...box, rotation: number(obj.angle), zIndex }
  if (kind === 'image') {
    const src = obj.imageObj?.src ?? obj.src
    if (typeof src !== 'string' || !/^data:image\/(?:png|jpeg|gif)[;,]/i.test(src)) return null
    return { ...rec, src }
  }
  if (kind === 'text') {
    return {
      ...rec,
      text: String(obj.text ?? ''),
      fontSize: number(obj.fontSize, 32),
      fontFamily: obj.fontFamily ?? 'Oxygen',
      fill: typeof obj.fill === 'string' ? obj.fill : '#000000',
    }
  }
  const stroke = typeof obj.stroke === 'string' ? obj.stroke : 'rgba(0,0,0,0)'
  const common = {
    stroke,
    strokeWidth: number(obj.strokeWidth, 1),
    strokeDashed: Boolean(obj.strokeDashArray?.length),
  }
  if (kind === 'line') {
    const dx = (number(obj.x2) - number(obj.x1)) * number(obj.scaleX, 1)
    const dy = (number(obj.y2) - number(obj.y1)) * number(obj.scaleY, 1)
    if (obj.width == null) box.x += Math.abs(dx) / 2
    if (obj.height == null) box.y += Math.abs(dy) / 2
    const x = obj.left == null ? (number(obj.x1) + number(obj.x2)) / 2 : box.x
    const y = obj.top == null ? (number(obj.y1) + number(obj.y2)) / 2 : box.y
    return {
      ...rec,
      ...common,
      x,
      y,
      x1: x - dx / 2,
      y1: y - dy / 2,
      x2: x + dx / 2,
      y2: y + dy / 2,
      width: Math.abs(dx),
      height: Math.abs(dy),
      axisLocked: Boolean(obj.axes),
    }
  }
  const fill = typeof obj.fill === 'string' ? regionFill(obj.fill) : 'rgba(0,0,0,0)'
  return { ...rec, ...common, fill, ...(kind === 'rect' ? { cornerRadius: number(obj.rx) } : {}) }
}

/**
 * Convert legacy background data into independent region records.
 * @param {object|string|Map|Array} legacy Fabric object map or its JSON representation.
 * @returns {{regions:Array<object>,warnings:string[]}} Regions and conversion warnings.
 */
export function legacyDrawingToRegions(legacy) {
  const entries = drawingEntries(legacy)
  const sequence = entries.get('sequence')
  const order = Array.isArray(sequence) ? sequence : []
  const regions = new Map()
  const warnings = []
  let freehand = 0
  let index = 0
  for (const [key, obj] of entries) {
    const id = String(key)
    if (IGNORED.has(id.toLowerCase())) continue
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
      warnings.push(`Skipped invalid legacy drawing object ${id}`)
      continue
    }
    if (obj.visible === false) continue
    const type = String(obj.type ?? obj.Type ?? '').toLowerCase()
    if (type === 'path') {
      freehand++
      continue
    }
    if (['group', 'ungroup', 'activeselection'].includes(type)) continue
    const rec = convertObject(
      id,
      obj,
      order.includes(id) ? order.indexOf(id) : order.length + index
    )
    if (rec) regions.set(id, rec)
    else warnings.push(`Skipped unsupported legacy drawing object ${id}`)
    index++
  }
  if (freehand) {
    warnings.push(`Ignored ${freehand} freehand drawing stroke(s) from the legacy background`)
  }
  convertGroups(entries, regions, order, warnings)
  const rotated = [...regions.values()].filter(
    (rec) => rec.kind !== 'group' && rec.rotation % 360 !== 0
  ).length
  if (rotated) {
    warnings.push(`${rotated} legacy drawing object(s) have rotation that is not displayed`)
  }
  return { regions: [...regions.values()], warnings }
}

/**
 * Recreate group membership, flattening nested groups to a single level.
 * @param {Map<string,object>} entries Legacy entries.
 * @param {Map<string,object>} regions Converted records.
 * @param {Array<string>} order Legacy stacking order.
 * @param {Array<string>} warnings Conversion warnings.
 * @returns {void}
 */
function convertGroups(entries, regions, order, warnings) {
  const groups = [...entries].filter(
    ([, obj]) => obj?.visible !== false && /^group$/i.test(obj?.type ?? obj?.Type ?? '')
  )
  const nested = new Set(
    groups
      .flatMap(([, obj]) => obj.members ?? [])
      .filter((id) => groups.some(([key]) => key === id))
  )
  const claimed = new Set()
  const processed = new Set()
  for (const [id, obj] of groups) {
    if (nested.has(id)) continue
    const box = geometry(obj)
    const transform = {
      x: box.x,
      y: box.y,
      sx: number(obj.scaleX, 1),
      sy: number(obj.scaleY, 1),
      angle: number(obj.angle),
    }
    const members = collectMembers(
      id,
      obj,
      transform,
      entries,
      regions,
      new Set(),
      claimed,
      processed,
      warnings
    )
    if (members.length < 2) {
      warnings.push(`Skipped legacy drawing group ${id} with fewer than two supported members`)
      continue
    }
    members.forEach((member) => claimed.add(member))
    const bounds = regionBounds(members.map((member) => regions.get(member)))
    regions.set(id, {
      id,
      kind: 'group',
      ...bounds,
      rotation: number(obj.angle),
      zIndex: Math.max(0, order.indexOf(id)),
      memberIds: members,
    })
  }
  for (const [id] of groups) {
    if (!processed.has(id)) warnings.push(`Skipped cyclic legacy drawing group ${id}`)
  }
}

/**
 * Find supported leaves of a group without allowing cycles.
 * @param {string} id Group id.
 * @param {object} group Current legacy group.
 * @param {object} transform Parent-to-model transform.
 * @param {Map<string,object>} entries Legacy entries.
 * @param {Map<string,object>} regions Converted records.
 * @param {Set<string>} visited Visited groups.
 * @param {Set<string>} claimed Members already assigned to a group.
 * @param {Set<string>} processed Groups visited during conversion.
 * @param {Array<string>} warnings Conversion warnings.
 * @returns {Array<string>} Region ids.
 */
function collectMembers(
  id,
  group,
  transform,
  entries,
  regions,
  visited,
  claimed,
  processed,
  warnings
) {
  if (visited.has(id)) {
    warnings.push(`Skipped cyclic legacy drawing group ${id}`)
    return []
  }
  visited.add(id)
  processed.add(id)
  const result = []
  for (const [index, member] of (group?.members ?? []).entries()) {
    const memberId = String(member)
    const embedded = group.objects?.[index]
    const saved = entries.get(memberId)
    const child =
      embedded && saved
        ? { ...saved, ...embedded, members: embedded.members ?? saved.members }
        : (embedded ?? saved)
    if (!child || claimed.has(memberId)) {
      warnings.push(`Skipped missing or already grouped member ${memberId}`)
      continue
    }
    if (/^group$/i.test(child.type ?? child.Type ?? '')) {
      warnings.push(`Flattened nested legacy drawing group ${memberId}`)
      const box = geometry(child)
      const centre = embedded ? transformPoint(box.x, box.y, transform) : { x: box.x, y: box.y }
      const nested = {
        ...centre,
        sx: (embedded ? transform.sx : 1) * number(child.scaleX, 1),
        sy: (embedded ? transform.sy : 1) * number(child.scaleY, 1),
        angle: (embedded ? transform.angle : 0) + number(child.angle),
      }
      result.push(
        ...collectMembers(
          memberId,
          child,
          nested,
          entries,
          regions,
          visited,
          claimed,
          processed,
          warnings
        )
      )
      continue
    }
    const original = regions.get(memberId)
    const rec = convertObject(memberId, child, original?.zIndex ?? 0)
    if (!rec || child.visible === false) {
      warnings.push(`Skipped missing or unsupported group member ${memberId}`)
      continue
    }
    if (!embedded) {
      regions.set(memberId, rec)
      result.push(memberId)
      continue
    }
    const centre = transformPoint(rec.x, rec.y, transform)
    rec.x = centre.x
    rec.y = centre.y
    rec.width *= Math.abs(transform.sx)
    rec.height *= Math.abs(transform.sy)
    rec.rotation += transform.angle
    if (rec.kind === 'line') {
      const a = transformPoint(rec.x1, rec.y1, transform)
      const b = transformPoint(rec.x2, rec.y2, transform)
      Object.assign(rec, { x1: a.x, y1: a.y, x2: b.x, y2: b.y })
    }
    regions.set(memberId, rec)
    result.push(memberId)
  }
  return [...new Set(result)]
}

/**
 * Apply a group's scale and rotation to a child point.
 * @param {number} x Local x.
 * @param {number} y Local y.
 * @param {object} transform Group transform.
 * @returns {{x:number,y:number}} Point in model coordinates.
 */
function transformPoint(x, y, transform) {
  const radians = (transform.angle * Math.PI) / 180
  const cos = Math.cos(radians)
  const sin = Math.sin(radians)
  return {
    x: transform.x + x * transform.sx * cos - y * transform.sy * sin,
    y: transform.y + x * transform.sx * sin + y * transform.sy * cos,
  }
}
