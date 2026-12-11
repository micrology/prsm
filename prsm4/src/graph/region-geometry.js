/*********************************************************************************************
PRSM Participatory System Mapper

Copyright (c) [2022] Nigel Gilbert email: prsm@prsm.uk
This software is licenced under the PolyForm Noncommercial License 1.0.0
<https://polyformproject.org/licenses/noncommercial/1.0.0>
See the file LICENSE.md for details.

Geometry for drawing gestures.
********************************************************************************************/
import { regionFill } from './regions-model.js'

/**
 * Make a region from two model-coordinate pointer positions.
 * @param {'rect'|'collection'|'ellipse'|'line'} kind Drawing tool.
 * @param {{x:number,y:number}} start Pointer down position.
 * @param {{x:number,y:number}} end Pointer release position.
 * @param {object} options Current tool options.
 * @param {number} zIndex Drawing order.
 * @returns {object|null} Region, or null for a zero-sized gesture.
 */
export function regionFromDrag(kind, start, end, options, zIndex) {
  let dx = end.x - start.x
  let dy = end.y - start.y
  if (kind === 'line' && options.axisLocked) {
    if (Math.abs(dx) >= Math.abs(dy)) dy = 0
    else dx = 0
  }
  if (kind === 'ellipse' && options.circle && (dx || dy)) {
    const size = Math.max(Math.abs(dx), Math.abs(dy))
    dx = (Math.sign(dx) || 1) * size
    dy = (Math.sign(dy) || 1) * size
  }

  if (kind === 'line' ? !dx && !dy : !dx || !dy) return null
  const width = Math.abs(dx)
  const height = Math.abs(dy)
  const common = {
    kind,
    x: start.x + dx / 2,
    y: start.y + dy / 2,
    width,
    height,
    rotation: 0,
    zIndex,
    stroke: options.stroke,
    strokeWidth: kind === 'line' ? Math.max(1, options.strokeWidth) : options.strokeWidth,
  }
  if (kind === 'line') {
    return {
      ...common,
      x1: start.x,
      y1: start.y,
      x2: start.x + dx,
      y2: start.y + dy,
      strokeDashed: options.strokeDashed,
      axisLocked: options.axisLocked,
    }
  }
  return {
    ...common,
    fill: regionFill(options.fill),
    strokeDashed: options.strokeDashed,
    ...(['rect', 'collection'].includes(kind) ? { cornerRadius: options.rounded ? 10 : 0 } : {}),
  }
}

/**
 * Rotate a line to the nearest axis without changing its centre or length.
 * @param {object} rec Line record.
 * @returns {object} Updated line geometry.
 */
export function alignLineToAxis(rec) {
  const dx = rec.x2 - rec.x1
  const dy = rec.y2 - rec.y1
  const length = Math.hypot(dx, dy)
  const x = (rec.x1 + rec.x2) / 2
  const y = (rec.y1 + rec.y2) / 2
  const horizontal = Math.abs(dx) >= Math.abs(dy)
  const halfX = horizontal ? (Math.sign(dx) * length) / 2 : 0
  const halfY = horizontal ? 0 : (Math.sign(dy) * length) / 2
  return {
    x,
    y,
    x1: x - halfX,
    x2: x + halfX,
    y1: y - halfY,
    y2: y + halfY,
    width: Math.abs(halfX * 2),
    height: Math.abs(halfY * 2),
  }
}

/**
 * Find the closest edge or centre alignment on each axis.
 * @param {object} moving Bounds of the moving selection.
 * @param {object[]} targets Bounds of other objects.
 * @param {number} threshold Maximum distance in model units.
 * @returns {object} Snap offsets, guide coordinates and their matching target bounds.
 */
export function regionSnap(moving, targets, threshold) {
  const result = {
    x: 0,
    y: 0,
    guideX: null,
    guideY: null,
    targetX: null,
    targetY: null,
    centerX: false,
    centerY: false,
  }
  for (const axis of ['x', 'y']) {
    const values = (bounds) => [
      bounds[`${axis}1`],
      (bounds[`${axis}1`] + bounds[`${axis}2`]) / 2,
      bounds[`${axis}2`],
    ]
    let best = threshold
    for (const target of targets) {
      for (const [fromIndex, from] of values(moving).entries()) {
        for (const [toIndex, to] of values(target).entries()) {
          const delta = to - from
          if (Math.abs(delta) > best) continue
          best = Math.abs(delta)
          result[axis] = delta
          result[axis === 'x' ? 'guideX' : 'guideY'] = to
          result[axis === 'x' ? 'targetX' : 'targetY'] = target
          result[axis === 'x' ? 'centerX' : 'centerY'] = fromIndex === 1 && toIndex === 1
        }
      }
    }
  }
  return result
}

/**
 * Expand small selection bounds so resize targets do not overlap on screen.
 * @param {object} bounds Model-coordinate selection bounds.
 * @param {number} zoom Current viewport zoom.
 * @returns {object} Expanded model-coordinate bounds.
 */
export function resizeHandleBounds(bounds, zoom) {
  const halfWidth = Math.max((bounds.x2 - bounds.x1) / 2, 24 / zoom)
  const halfHeight = Math.max((bounds.y2 - bounds.y1) / 2, 24 / zoom)
  const x = (bounds.x1 + bounds.x2) / 2
  const y = (bounds.y1 + bounds.y2) / 2
  return { x1: x - halfWidth, y1: y - halfHeight, x2: x + halfWidth, y2: y + halfHeight }
}

/**
 * Scale region geometry between two axis-aligned selection bounds.
 * @param {object} rec Original record with width and height resolved where needed.
 * @param {object} from Original bounds.
 * @param {object} to New bounds.
 * @returns {object} Geometry fields to update.
 */
export function resizeRegion(rec, from, to) {
  const sx = (to.x2 - to.x1) / (from.x2 - from.x1)
  const sy = (to.y2 - to.y1) / (from.y2 - from.y1)
  const x = (value) => to.x1 + (value - from.x1) * sx
  const y = (value) => to.y1 + (value - from.y1) * sy
  if (rec.kind === 'line') {
    const x1 = x(rec.x1)
    const y1 = y(rec.y1)
    const x2 = x(rec.x2)
    const y2 = y(rec.y2)
    return {
      x: (x1 + x2) / 2,
      y: (y1 + y2) / 2,
      width: Math.abs(x2 - x1),
      height: Math.abs(y2 - y1),
      x1,
      y1,
      x2,
      y2,
    }
  }
  const patch = { x: x(rec.x), y: y(rec.y), width: rec.width * sx, height: rec.height * sy }
  if (rec.kind === 'text') patch.fontSize = (rec.fontSize ?? 32) * Math.min(sx, sy)
  return patch
}
