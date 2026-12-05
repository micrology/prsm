import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MapStore } from '../../src/graph/store.js'
import { copyRegions, pasteRegions } from '../../src/graph/regions-clipboard.js'

test('copy and paste a group remaps its members and offsets line endpoints in one undo step', () => {
  const store = new MapStore()
  const a = store.addRegion({ kind: 'rect', x: 0, y: 0, width: 10, height: 10 })
  const b = store.addRegion({ kind: 'line', x: 10, y: 0, x1: 5, y1: 0, x2: 15, y2: 0 })
  const group = store.groupRegions([a, b])
  const [copy] = pasteRegions(store, copyRegions(store, [group]))
  const pasted = store.regions.get(copy)
  assert.equal(pasted.kind, 'group')
  assert.notDeepEqual(pasted.memberIds, [a, b])
  const line = pasted.memberIds
    .map((id) => store.regions.get(id))
    .find((rec) => rec.kind === 'line')
  assert.deepEqual([line.x1, line.y1, line.x2, line.y2], [45, 40, 55, 40])
  store.undo()
  assert.equal(store.regions.has(copy), false)
  assert.equal(store.regions.size, 3)
  store.doc.destroy()
})

test('invalid clipboard data does not alter the map', () => {
  const store = new MapStore()
  assert.throws(
    () =>
      pasteRegions(store, {
        format: 'prsm4-drawing-selection',
        version: 1,
        regions: [{ id: 'a', kind: 'image', x: 0, y: 0, src: 'https://example.com/image' }],
      }),
    /drawing/
  )
  assert.equal(store.regions.size, 0)
  store.doc.destroy()
})
