import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as Y from 'yjs'
import { legacyRoomSnapshot, roomHasData } from '../../src/app/legacy-room.js'
import { MapStore } from '../../src/graph/store.js'

test('empty legacy room does not create a map', () => {
  const doc = new Y.Doc()
  assert.equal(legacyRoomSnapshot(doc), null)
  doc.destroy()
})

test('malformed legacy records fail migration without altering the source', () => {
  for (const [kind, name] of [
    ['factor', 'nodes'],
    ['link', 'edges'],
  ]) {
    const doc = new Y.Doc()
    doc.getMap(name).set('invalid', null)
    const before = Y.encodeStateAsUpdate(doc)
    assert.throws(() => legacyRoomSnapshot(doc), new RegExp(`invalid ${kind} record`))
    assert.deepEqual(Y.encodeStateAsUpdate(doc), before)
    doc.destroy()
  }
})

test('a PRSM 4 room with partial data is not treated as empty', () => {
  for (const field of ['meta', 'nodes', 'edges', 'styles', 'regions', 'history']) {
    const store = new MapStore()
    assert.equal(roomHasData(store), false)
    if (field === 'history') store.history.push([{ time: 1 }])
    else store[field].set('existing', { value: true })
    assert.equal(roomHasData(store), true, field)
    store.doc.destroy()
  }
})

test('legacy room snapshot converts factors, links and drawings without changing the source', () => {
  const doc = new Y.Doc()
  doc.getMap('nodes').set('a', { id: 'a', label: 'First', x: 0, y: 0, grp: 'group0' })
  doc.getMap('nodes').set('b', { id: 'b', label: 'Second', x: 10, y: 20, grp: 'group0' })
  doc.getMap('nodes').set('dummy', { dummy: true })
  doc.getMap('edges').set('ab', { id: 'ab', from: 'a', to: 'b', label: 'Link', att1: 'strong' })
  doc.getMap('network').set('mapTitle', 'Old room')
  doc.getMap('network').set('attributeTitles', { att1: 'Strength' })
  doc.getMap('network').set('viewOnly', true)
  doc.getMap('drawing').set('background', { type: 'rect', width: 20, height: 10 })
  doc.getArray('history').push([{ time: 1, user: 'Tester', action: 'made map' }])
  const before = Y.encodeStateAsUpdate(doc)
  const { file, warnings } = legacyRoomSnapshot(doc)
  assert.equal(file.meta.title, 'Old room')
  assert.equal(file.meta.viewOnly, true)
  assert.equal(file.nodes.length, 2)
  assert.equal(file.edges[0].source, 'a')
  assert.equal(file.edges[0].att1, 'strong')
  assert.equal(file.meta.attributeTitles.att1, 'Strength')
  assert.equal(file.regions[0].kind, 'rect')
  assert.equal(file.history.length, 1)
  assert.deepEqual(warnings, [])
  assert.deepEqual(Y.encodeStateAsUpdate(doc), before)
  doc.destroy()
})

test('retains and warns about a legacy room containing only V1 underlay instructions', () => {
  const doc = new Y.Doc()
  doc.getArray('points').push([{ x: 1, y: 2 }])
  const { file, warnings } = legacyRoomSnapshot(doc)
  assert.deepEqual(file.meta.legacyUnderlay, [{ x: 1, y: 2 }])
  assert.match(warnings.join('; '), /underlay.*not supported/)
  doc.destroy()
})

test('warns once per factor when non-finite coordinates are replaced', () => {
  const doc = new Y.Doc()
  const nodes = doc.getMap('nodes')
  nodes.set('a', { id: 'a', x: NaN, y: Infinity })
  nodes.set('b', { id: 'b', x: 7, y: -Infinity })
  nodes.set('c', { id: 'c', x: 0, y: 1 })
  nodes.set('dummy', { dummy: true, x: NaN, y: NaN })
  const before = Y.encodeStateAsUpdate(doc)
  const { file, warnings } = legacyRoomSnapshot(doc)
  assert.deepEqual(
    file.nodes.map(({ x, y }) => [x, y]),
    [
      [0, 0],
      [7, 0],
      [0, 1],
    ]
  )
  assert.deepEqual(warnings, [
    '2 legacy factors had invalid coordinates; affected coordinates were set to zero',
  ])
  assert.deepEqual(Y.encodeStateAsUpdate(doc), before)
  doc.destroy()
})
