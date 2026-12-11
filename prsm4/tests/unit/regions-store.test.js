import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MapStore } from '../../src/graph/store.js'
import { createDefaultMap } from '../../src/graph/defaults.js'
import { readMapFile, writeMapFile } from '../../src/app/map-file.js'
import { clusterBy, clusterByLouvain } from '../../src/graph/cluster.js'

test('Collections round-trip and deleting the last member is undone with the factor', () => {
  const store = new MapStore()
  store.loadFile(createDefaultMap())
  const a = store.addNode({ x: 0, y: 0 })
  const b = store.addNode({ x: 50, y: 0 })
  const id = store.addRegion({ kind: 'collection', x: 25, y: 0, memberIds: [a, b] })
  assert.deepEqual(readMapFile(writeMapFile(store)).file.regions[0].memberIds, [a, b])
  store.undoManager.stopCapturing()
  store.remove([a])
  assert.deepEqual(store.regions.get(id).memberIds, [b])
  store.undoManager.stopCapturing()
  store.remove([b])
  assert.equal(store.regions.has(id), false)
  store.undo()
  assert.equal(store.nodes.has(b), true)
  assert.deepEqual(store.regions.get(id).memberIds, [b])
  store.undo()
  assert.deepEqual(store.regions.get(id).memberIds, [a, b])
  store.doc.destroy()
})

test('Collections reject invalid members, overlapping membership and clustering', () => {
  const store = new MapStore()
  store.loadFile(createDefaultMap())
  const a = store.addNode({ x: 0, y: 0 })
  const rec = { kind: 'collection', x: 0, y: 0, memberIds: [a] }
  assert.throws(() => store.addRegion({ ...rec, memberIds: [] }), /No factors in the Collection/)
  assert.throws(() => store.addRegion({ ...rec, memberIds: ['missing'] }), /membership/)
  const id = store.addRegion(rec)
  assert.throws(() => store.addRegion(rec), /already in a Collection/)
  assert.throws(() => clusterBy(store, 'style'), /Collections/)
  assert.throws(() => clusterByLouvain(store), /Collections/)
  const file = store.toFile()
  file.regions[0].memberIds = ['missing']
  assert.throws(() => readMapFile(JSON.stringify(file)), /Collection membership/)
  assert.throws(() => store.loadFile(file), /Collection membership/)
  store.removeRegions([id])
  store.setSetting('cluster', 'style')
  assert.throws(() => store.addRegion(rec), /clustering/)
  store.doc.destroy()
})

test('Collection conflicts identify every already assigned factor', () => {
  const store = new MapStore()
  const a = store.addNode({ label: 'First\nfactor' })
  const b = store.addNode({ label: 'Second factor' })
  const c = store.addNode({ label: 'Available' })
  store.addRegion({ kind: 'collection', x: 0, y: 0, memberIds: [a, b] })
  assert.throws(() => store.addRegion({ kind: 'collection', x: 0, y: 0, memberIds: [a] }), {
    message: 'The factor First factor is already in a Collection',
  })
  assert.throws(() => store.addRegion({ kind: 'collection', x: 0, y: 0, memberIds: [a, b, c] }), {
    message: 'The factors First factor, Second factor are already in a Collection',
  })
  store.doc.destroy()
})

test('region descriptions survive file round-trips and undo', () => {
  const store = new MapStore()
  store.loadFile(createDefaultMap())
  const id = store.addRegion({ kind: 'rect', x: 0, y: 0, width: 40, height: 30 })
  store.updateRegion(id, { label: 'Region description' })
  assert.equal(readMapFile(writeMapFile(store)).file.regions[0].label, 'Region description')
  store.undo()
  assert.equal(store.regions.get(id).label, undefined)
  store.redo()
  assert.equal(store.regions.get(id).label, 'Region description')
  store.doc.destroy()
})

test('dashed borders survive map file round-trips', () => {
  const store = new MapStore()
  store.loadFile(createDefaultMap())
  const factor = store.addNode({ x: 0, y: 0 })
  store.addRegion({ kind: 'rect', x: 0, y: 0, width: 40, height: 30, strokeDashed: true })
  store.addRegion({ kind: 'collection', x: 0, y: 0, memberIds: [factor], strokeDashed: true })
  store.addRegion({ kind: 'ellipse', x: 0, y: 0, width: 40, height: 30, strokeDashed: true })
  const regions = readMapFile(writeMapFile(store)).file.regions
  assert.deepEqual(
    regions.map((region) => region.strokeDashed),
    [true, true, true]
  )
  store.doc.destroy()
})

test('regions round-trip with the map and are cleared when loading an older file', () => {
  const store = new MapStore()
  const file = createDefaultMap()
  file.regions = [{ id: 'region-1', kind: 'rect', x: 10, y: 20, width: 30, height: 40 }]
  store.loadFile(file)
  assert.deepEqual(store.toFile().regions, file.regions)
  assert.deepEqual(readMapFile(writeMapFile(store)).file.regions, file.regions)
  store.loadFile(createDefaultMap())
  assert.deepEqual(store.toFile().regions, [])
  store.doc.destroy()
})

test('invalid regions do not replace the current map', () => {
  const store = new MapStore()
  store.loadFile(createDefaultMap())
  const id = store.addNode({ label: 'Keep me' })
  const base = store.toFile()
  const rect = { id: 'r', kind: 'rect', x: 0, y: 0, width: 10, height: 10 }
  for (const regions of [
    null,
    [rect, rect],
    [{ ...rect, id }],
    [{ ...rect, label: 10 }],
    [rect, { id: 'g', kind: 'group', x: 0, y: 0, memberIds: ['r', 'missing'] }],
  ]) {
    const file = { ...base, regions }
    assert.throws(() => store.loadFile(file), /drawing/)
    assert.throws(() => readMapFile(JSON.stringify(file)), /drawing/)
    assert.equal(store.nodes.get(id).label, 'Keep me')
  }
  store.doc.destroy()
})

test('region edits share the factor undo timeline and respect read-only mode', () => {
  const store = new MapStore()
  store.transact(() => store.regions.set('r', { kind: 'rect', x: 0, y: 0 }))
  store.undoManager.stopCapturing()
  const node = store.addNode({ label: 'Factor' })
  store.undo()
  assert.equal(store.nodes.has(node), false)
  assert.equal(store.regions.has('r'), true)
  store.undo()
  assert.equal(store.regions.has('r'), false)
  store.redo()
  assert.equal(store.regions.has('r'), true)
  store.meta.set('viewOnly', true)
  assert.throws(() => store.transact(() => store.regions.delete('r')), /read-only/)
  store.doc.destroy()
})

test('consecutive region creations remain separate undo steps', () => {
  const store = new MapStore()
  const a = store.addRegion({ kind: 'rect', x: 0, y: 0 })
  const b = store.addRegion({ kind: 'rect', x: 10, y: 10 })
  store.undo()
  assert.equal(store.regions.has(a), true)
  assert.equal(store.regions.has(b), false)
  store.undo()
  assert.equal(store.regions.has(a), false)
  store.doc.destroy()
})

test('group move, ungroup, and group deletion preserve member invariants', () => {
  const store = new MapStore()
  const a = store.addRegion({ kind: 'rect', x: 0, y: 0, width: 10, height: 10, zIndex: 1 })
  const b = store.addRegion({
    kind: 'line',
    x: 20,
    y: 0,
    width: 10,
    height: 0,
    x1: 15,
    y1: 0,
    x2: 25,
    y2: 0,
    zIndex: 2,
  })
  store.undoManager.stopCapturing()
  const group = store.groupRegions([a, b])
  assert.throws(() => store.groupRegions([a, b]), /ungrouped/)
  store.moveRegions({ [group]: { x: 15, y: 5 } })
  assert.deepEqual([store.regions.get(a).x, store.regions.get(a).y], [5, 5])
  assert.deepEqual([store.regions.get(b).x1, store.regions.get(b).y1], [20, 5])
  store.undoManager.stopCapturing()
  store.ungroupRegion(group)
  assert.equal(store.regions.has(a), true)
  assert.equal(store.regions.has(b), true)
  store.undo()
  assert.equal(store.regions.has(group), true)
  store.undoManager.stopCapturing()
  store.removeRegions([group])
  assert.equal(store.regions.size, 0)
  store.undo()
  assert.equal(store.regions.size, 3)
  store.doc.destroy()
})

test('grouping measures text bounds and undoes the group and measurements together', () => {
  const store = new MapStore()
  const a = store.addRegion({ kind: 'text', x: 0, y: 0, text: 'Label' })
  const b = store.addRegion({ kind: 'rect', x: 30, y: 0, width: 10, height: 10 })
  const group = store.groupRegions([a, b], { [a]: { width: 20, height: 10 } })
  assert.equal(store.regions.get(a).width, 20)
  assert.equal(store.regions.get(group).width, 45)
  store.moveRegions({ [group]: { x: 17.5, y: 5 } })
  assert.equal(store.regions.get(group).width, 45)
  store.undo()
  store.undo()
  assert.equal(store.regions.has(group), false)
  assert.equal(store.regions.get(a).width, undefined)
  store.doc.destroy()
})

test('removing a member dissolves a two-member group; z-order is undoable', () => {
  const store = new MapStore()
  const a = store.addRegion({ kind: 'rect', x: 0, y: 0, width: 1, height: 1, zIndex: 0 })
  const b = store.addRegion({ kind: 'rect', x: 1, y: 0, width: 1, height: 1, zIndex: 1 })
  const group = store.groupRegions([a, b])
  store.undoManager.stopCapturing()
  store.setRegionZOrder(a, 'front')
  assert.ok(store.regions.get(a).zIndex > store.regions.get(b).zIndex)
  store.undo()
  assert.equal(store.regions.get(a).zIndex, 0)
  store.removeRegions([a])
  assert.equal(store.regions.has(group), false)
  assert.equal(store.regions.has(b), true)
  store.doc.destroy()
})

test('resizing multiple regions is one undo step and rejects missing regions', () => {
  const store = new MapStore()
  const a = store.addRegion({ kind: 'rect', x: 0, y: 0, width: 10, height: 10 })
  const b = store.addRegion({ kind: 'rect', x: 20, y: 0, width: 10, height: 10 })
  store.resizeRegions({ [a]: { width: 20 }, [b]: { x: 40, width: 20 } })
  assert.equal(store.regions.get(a).width, 20)
  assert.equal(store.regions.get(b).x, 40)
  store.undo()
  assert.equal(store.regions.get(a).width, 10)
  assert.equal(store.regions.get(b).x, 20)
  assert.throws(
    () => store.resizeRegions({ [a]: { width: 50 }, missing: { width: 50 } }),
    /no longer exists/
  )
  assert.equal(store.regions.get(a).width, 10)
  store.doc.destroy()
})

test('moving a group in the stacking order moves its members together and undoes together', () => {
  const store = new MapStore()
  const a = store.addRegion({ kind: 'rect', x: 0, y: 0, zIndex: 1 })
  const b = store.addRegion({ kind: 'rect', x: 10, y: 0, zIndex: 3 })
  const other = store.addRegion({ kind: 'rect', x: 20, y: 0, zIndex: 2 })
  const group = store.groupRegions([a, b])
  store.setRegionZOrder(group, 'front')
  assert.ok(store.regions.get(a).zIndex > store.regions.get(other).zIndex)
  assert.ok(store.regions.get(b).zIndex > store.regions.get(a).zIndex)
  store.undo()
  assert.equal(store.regions.get(a).zIndex, 1)
  assert.equal(store.regions.get(b).zIndex, 3)
  store.setRegionZOrder(group, 'back')
  assert.ok(store.regions.get(b).zIndex < store.regions.get(other).zIndex)
  assert.ok(store.regions.get(a).zIndex < store.regions.get(b).zIndex)
  store.doc.destroy()
})
