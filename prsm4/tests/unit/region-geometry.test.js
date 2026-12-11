import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  regionFromDrag,
  regionSnap,
  resizeHandleBounds,
  resizeRegion,
} from '../../src/graph/region-geometry.js'
import { DrawingMove } from '../../src/app/drawing-move.js'

const options = {
  stroke: '#000000',
  strokeWidth: 2,
  fill: '#fff',
  rounded: true,
  strokeDashed: true,
  axisLocked: true,
}

test('drawing geometry handles reverse drags and white fills', () => {
  const rect = regionFromDrag('rect', { x: 20, y: 30 }, { x: 0, y: 10 }, options, 3)
  assert.deepEqual([rect.x, rect.y, rect.width, rect.height], [10, 20, 20, 20])
  assert.equal(rect.fill, 'rgba(0,0,0,0)')
  assert.equal(rect.cornerRadius, 10)
  assert.equal(regionFromDrag('ellipse', { x: 1, y: 1 }, { x: 1, y: 10 }, options, 0), null)
})

test('new shapes retain their dashed-border option', () => {
  for (const kind of ['rect', 'collection', 'ellipse']) {
    for (const strokeDashed of [true, false]) {
      const rec = regionFromDrag(
        kind,
        { x: 0, y: 0 },
        { x: 20, y: 20 },
        { ...options, strokeDashed },
        0
      )
      assert.equal(rec.strokeDashed, strokeDashed)
    }
  }
})

test('axis-locked lines retain endpoints and discard zero-length gestures', () => {
  const line = regionFromDrag('line', { x: 2, y: 5 }, { x: 8, y: 7 }, options, 0)
  assert.deepEqual([line.x1, line.y1, line.x2, line.y2], [2, 5, 8, 5])
  assert.equal(line.strokeDashed, true)
  assert.equal(
    regionFromDrag('line', { x: 0, y: 0 }, { x: 5, y: 0 }, { ...options, strokeWidth: 0 }, 0)
      .strokeWidth,
    1
  )
  assert.equal(
    regionFromDrag('rect', { x: 0, y: 0 }, { x: 5, y: 5 }, { ...options, strokeWidth: 0 }, 0)
      .strokeWidth,
    0
  )
  assert.equal(regionFromDrag('line', { x: 1, y: 1 }, { x: 1, y: 1 }, options, 0), null)
})

test('circle option constrains ellipse creation in either direction', () => {
  const circle = regionFromDrag(
    'ellipse',
    { x: 20, y: 30 },
    { x: 10, y: 25 },
    {
      ...options,
      circle: true,
    },
    0
  )
  assert.deepEqual([circle.x, circle.y, circle.width, circle.height], [15, 25, 10, 10])
  const horizontal = regionFromDrag(
    'ellipse',
    { x: 0, y: 0 },
    { x: 10, y: 0 },
    {
      ...options,
      circle: true,
    },
    0
  )
  assert.deepEqual([horizontal.width, horizontal.height], [10, 10])
  assert.equal(
    regionFromDrag(
      'ellipse',
      { x: 1, y: 1 },
      { x: 1, y: 1 },
      {
        ...options,
        circle: true,
      },
      0
    ),
    null
  )
})

test('snapping chooses the nearest edge or centre independently on each axis', () => {
  const moving = { x1: 0, x2: 10, y1: 0, y2: 10 }
  const targets = [
    { x1: 13, x2: 23, y1: 30, y2: 40 },
    { x1: 50, x2: 60, y1: 11, y2: 21 },
  ]
  assert.deepEqual(regionSnap(moving, targets, 4), {
    x: 3,
    y: 1,
    guideX: 13,
    guideY: 11,
    targetX: targets[0],
    targetY: targets[1],
    centerX: false,
    centerY: false,
  })
  assert.deepEqual(regionSnap(moving, targets, 0.5), {
    x: 0,
    y: 0,
    guideX: null,
    guideY: null,
    targetX: null,
    targetY: null,
    centerX: false,
    centerY: false,
  })
})

test('snap distinguishes centre-to-centre from edge and centre-to-edge alignment', () => {
  const moving = { x1: 0, x2: 10, y1: 0, y2: 10 }
  const target = { x1: 2, x2: 8, y1: 20, y2: 30 }
  const snap = regionSnap(moving, [target], 0)
  assert.equal(snap.centerX, true)
  assert.equal(snap.guideX, 5)
  const edge = regionSnap(moving, [{ x1: 5, x2: 20, y1: 20, y2: 30 }], 0)
  assert.equal(edge.centerX, false)
  assert.equal(edge.guideX, 5)
})

test('snap guides span both objects with five screen pixels of padding', () => {
  const x = {
    style: { setProperty: (key, value) => (x[key] = value) },
    classList: { toggle: (key, value) => (x[key] = value) },
  }
  const y = {
    style: { setProperty: (key, value) => (y[key] = value) },
    classList: { toggle: (key, value) => (y[key] = value) },
  }
  const move = Object.assign(Object.create(DrawingMove.prototype), {
    cy: {
      container: () => ({ getBoundingClientRect: () => ({ left: 100, top: 50 }) }),
      pan: () => ({ x: 10, y: 20 }),
      zoom: () => 2,
    },
    guides: { firstElementChild: x, lastElementChild: y },
  })
  move.showGuides(
    {
      guideX: 5,
      guideY: 10,
      x: 1,
      y: -2,
      centerX: true,
      centerY: false,
      targetX: { y1: -10, y2: -4 },
      targetY: { x1: 20, x2: 30 },
    },
    { x1: 0, x2: 10, y1: 0, y2: 10 }
  )
  assert.deepEqual(
    [x['--guide-x'], x['--guide-start'], x['--guide-length']],
    ['120px', '45px', '46px']
  )
  assert.deepEqual(
    [y['--guide-y'], y['--guide-start'], y['--guide-length']],
    ['90px', '107px', '68px']
  )
  assert.equal(x['drawing-guide-center'], true)
  assert.equal(y['drawing-guide-center'], false)
})

test('resizing scales centres, dimensions and line endpoints together', () => {
  const from = { x1: 0, y1: 0, x2: 100, y2: 100 }
  const to = { x1: 0, y1: 0, x2: 200, y2: 50 }
  assert.deepEqual(resizeRegion({ kind: 'rect', x: 25, y: 50, width: 20, height: 40 }, from, to), {
    x: 50,
    y: 25,
    width: 40,
    height: 20,
  })

  assert.deepEqual(resizeRegion({ kind: 'line', x1: 0, y1: 100, x2: 100, y2: 0 }, from, to), {
    x: 100,
    y: 25,
    width: 200,
    height: 50,
    x1: 0,
    y1: 50,
    x2: 200,
    y2: 0,
  })
  assert.deepEqual(
    resizeRegion({ kind: 'text', x: 25, y: 50, width: 20, height: 40, fontSize: 24 }, from, to),
    { x: 50, y: 25, width: 40, height: 20, fontSize: 12 }
  )
})

test('resize targets remain separated for tiny selections at different zoom levels', () => {
  const bounds = { x1: 9, y1: 10, x2: 11, y2: 10 }
  assert.deepEqual(resizeHandleBounds(bounds, 1), { x1: -14, y1: -14, x2: 34, y2: 34 })
  assert.deepEqual(resizeHandleBounds(bounds, 2), { x1: -2, y1: -2, x2: 22, y2: 22 })
  const large = { x1: 0, y1: 0, x2: 100, y2: 80 }
  assert.deepEqual(resizeHandleBounds(large, 1), large)
})
