import { test } from 'node:test'
import assert from 'node:assert/strict'
import { legacyDrawingToRegions } from '../../src/graph/legacy-drawing.js'
import { regionFill } from '../../src/graph/regions-model.js'

test('converts legacy shapes, preserves sequence, and reports skipped strokes', () => {
  const drawing = {
    r: { type: 'Rect', left: 10, top: 20, width: 40, height: 20, scaleX: 2, fill: '#fff', rx: 10 },
    c: {
      type: 'Circle',
      left: 3,
      top: 4,
      radius: 5,
      scaleY: 2,
      originX: 'center',
      originY: 'center',
    },
    l: {
      type: 'Line',
      left: 10,
      top: 20,
      width: 30,
      height: 10,
      x1: 10,
      y1: 20,
      x2: 40,
      y2: 30,
      axes: true,
    },
    t: { type: 'IText', left: 0, top: 0, text: 'Notes', fontSize: 24 },
    i: { type: 'Image', width: 20, height: 10, imageObj: { src: 'data:image/png;base64,abc' } },
    path: { type: 'Path' },
    hidden: { type: 'Rect', visible: false },
    sequence: ['c', 'r'],
    undos: [{ type: 'path' }],
  }
  const { regions, warnings } = legacyDrawingToRegions(JSON.stringify(drawing))
  const byId = Object.fromEntries(regions.map((r) => [r.id, r]))
  assert.deepEqual([byId.r.x, byId.r.y, byId.r.width, byId.r.height], [50, 30, 80, 20])
  assert.equal(byId.r.fill, 'rgba(0,0,0,0)')
  assert.equal(byId.r.cornerRadius, 10)
  assert.deepEqual([byId.c.x, byId.c.y, byId.c.width, byId.c.height], [3, 4, 10, 20])
  assert.deepEqual([byId.l.x1, byId.l.y1, byId.l.x2, byId.l.y2], [10, 20, 40, 30])
  assert.equal(byId.l.axisLocked, true)
  assert.equal(byId.t.text, 'Notes')
  assert.equal(byId.i.src, 'data:image/png;base64,abc')
  assert.ok(byId.r.zIndex > byId.c.zIndex)
  assert.equal(regions.length, 5)
  assert.match(warnings.join(' '), /Ignored 1 freehand/)
})

test('converts group-relative members and flattens nested groups', () => {
  const rect = (left) => ({
    type: 'rect',
    originX: 'center',
    originY: 'center',
    left,
    top: 0,
    width: 10,
    height: 10,
  })
  const nested = {
    type: 'group',
    originX: 'center',
    originY: 'center',
    left: 20,
    top: 0,
    members: ['b', 'c'],
    objects: [rect(-5), rect(5)],
  }
  const serializedNested = { ...nested }
  delete serializedNested.members
  const input = {
    a: rect(0),
    b: rect(0),
    c: rect(0),
    inner: nested,
    outer: {
      type: 'group',
      originX: 'center',
      originY: 'center',
      left: 100,
      top: 50,
      scaleX: 2,
      members: ['a', 'inner'],
      objects: [rect(0), serializedNested],
    },
  }
  const { regions, warnings } = legacyDrawingToRegions(input)
  const byId = Object.fromEntries(regions.map((r) => [r.id, r]))
  assert.deepEqual(byId.outer.memberIds, ['a', 'b', 'c'])
  assert.equal(byId.inner, undefined)
  assert.deepEqual([byId.a.x, byId.b.x, byId.c.x], [100, 130, 150])
  assert.deepEqual([byId.a.y, byId.b.y, byId.c.y], [50, 50, 50])
  assert.match(warnings.join(' '), /Flattened nested/)
})

test('rejects invalid background and skips unsupported or external images', () => {
  assert.deepEqual(legacyDrawingToRegions(null), { regions: [], warnings: [] })
  assert.throws(() => legacyDrawingToRegions('not JSON'))
  const result = legacyDrawingToRegions(
    new Map([['image', { type: 'image', src: 'https://example.com/image.png' }]])
  )
  assert.equal(result.regions.length, 0)
  assert.match(result.warnings[0], /Skipped/)
})

test('preserves line endpoints when legacy dimensions are absent', () => {
  const { regions } = legacyDrawingToRegions({
    line: { type: 'line', left: 10, top: 20, x1: 10, y1: 20, x2: 40, y2: 30 },
  })
  assert.deepEqual([regions[0].x1, regions[0].y1, regions[0].x2, regions[0].y2], [10, 20, 40, 30])
})

test('reports cyclic legacy groups instead of silently dropping them', () => {
  const { warnings } = legacyDrawingToRegions({
    a: { type: 'group', members: ['b'] },
    b: { type: 'group', members: ['a'] },
  })
  assert.match(warnings.join(' '), /cyclic legacy drawing group/)
})

test('only pure white becomes transparent', () => {
  for (const color of ['#fff', '#FFFFFF', 'rgb(255, 255, 255)']) {
    assert.equal(regionFill(color), 'rgba(0,0,0,0)')
  }
  assert.equal(regionFill('#fffffe'), '#fffffe')
})
