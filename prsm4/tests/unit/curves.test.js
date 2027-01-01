import assert from 'node:assert/strict'
import test from 'node:test'
import { edgeCurveStyle } from '../../src/graph/curves.js'

const SIZES = { src: { hw: 45, hh: 27 }, tgt: { hw: 65.5, hh: 27 } }

/** Is the point inside a rectangle of the given half size, centred on the node? */
function inside(point, node, { hw, hh }) {
  return Math.abs(point.x - node.x) < hw && Math.abs(point.y - node.y) < hh
}

/** The end control points that lie inside their own node, which stops Cytoscape drawing the edge */
function trappedControlPoints(src, tgt, curve) {
  const style = edgeCurveStyle(src, tgt, curve, 0.5, SIZES)
  if (style['curve-style'] === 'straight') return []
  const dx = tgt.x - src.x
  const dy = tgt.y - src.y
  const len = Math.hypot(dx, dy)
  const points = style['control-point-weights'].map((w, i) => {
    const d = style['control-point-distances'][i]
    return { x: src.x + w * dx - (dy / len) * d, y: src.y + w * dy + (dx / len) * d }
  })
  return [
    inside(points[0], src, SIZES.src) && 'source',
    inside(points.at(-1), tgt, SIZES.tgt) && 'target',
  ].filter(Boolean)
}

test('curve control points stay out of the nodes all the way round', () => {
  const curves = [undefined, { side: 1, roundness: 0.3 }, { side: -1, roundness: 0.3 }]
  const failures = []
  for (const curve of curves) {
    for (let radius = 80; radius <= 300; radius += 10) {
      for (let degrees = 0; degrees < 360; degrees++) {
        const angle = (degrees * Math.PI) / 180
        const src = { x: radius * Math.cos(angle), y: radius * Math.sin(angle) }
        const trapped = trappedControlPoints(src, { x: 0, y: 0 }, curve)
        if (trapped.length) failures.push({ curve, radius, degrees, trapped })
      }
    }
  }
  assert.deepEqual(failures.slice(0, 5), [])
})
