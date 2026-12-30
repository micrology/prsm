import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as Y from 'yjs'
import { MapStore } from '../../src/graph/store.js'
import { factorColumns, linkColumns } from '../../src/graph/columns.js'
import { nodeElement } from '../../src/graph/graph.js'
import { cellValue, displayValue, filterRows } from '../../src/graph/tablemodel.js'

test('factor and link style columns list and assign only their named styles', () => {
  const store = new MapStore()
  store.styles.set('group0', { name: 'Sample', kind: 'node', css: {} })
  store.styles.set('group1', { name: 'Climate', kind: 'node', css: {} })
  store.styles.set('group2', { name: 'Climate', kind: 'node', css: {} })
  store.styles.set('edge0', { name: '', kind: 'edge', css: {} })
  store.styles.set('edge1', { name: 'Influence', kind: 'edge', css: {} })
  const peer = new MapStore()
  Y.applyUpdate(peer.doc, Y.encodeStateAsUpdate(store.doc))
  store.doc.on('update', (update) => Y.applyUpdate(peer.doc, update))
  for (const [columns, kind, unnamed, named, label, options] of [
    [
      factorColumns(store),
      'nodes',
      'group0',
      'group1',
      'Climate',
      [
        ['group1', 'Climate'],
        ['group2', 'Climate'],
      ],
    ],
    [linkColumns(store), 'edges', 'edge0', 'edge1', 'Influence', [['edge1', 'Influence']]],
  ]) {
    const overrides = { color: '#123456' }
    store[kind].set('a', { style: unnamed, overrides })
    store[kind].set('b', { style: unnamed, overrides })
    const column = columns.find((col) => col.id === 'style')
    assert.equal(column.editable, true)
    assert.deepEqual(column.options(), options)
    assert.equal(displayValue(column, { rec: { style: unnamed } }), '--')
    assert.equal(displayValue(column, { rec: { style: named } }), label)
    assert.equal(displayValue(column, { rec: { style: 'missing' } }), '--')
    assert.equal(column.value({ rec: { style: named } }), named)
    store.undoManager.stopCapturing()
    column.set(['a', 'b'], named)
    for (const id of ['a', 'b']) {
      assert.equal(store[kind].get(id).style, named)
      assert.deepEqual(store[kind].get(id).overrides, overrides)
      assert.equal(peer[kind].get(id).style, named)
      assert.deepEqual(peer[kind].get(id).overrides, overrides)
    }
    store.undo()
    assert.equal(store[kind].get('a').style, unnamed)
    assert.equal(store[kind].get('b').style, unnamed)
    store.redo()
    assert.equal(peer[kind].get('a').style, named)
    assert.equal(peer[kind].get('b').style, named)
  }
  peer.doc.destroy()
  store.doc.destroy()
})

test('table sizes map to the factor slider without changing its stored representation', () => {
  const store = new MapStore()
  store.nodes.set('a', { style: 'group0' })
  const column = factorColumns(store).find((col) => col.id === 'value')
  const row = () => ({ rec: store.nodes.get('a') })
  assert.equal(cellValue(column, row()), 1)
  for (const [value, slider] of [
    [1, undefined],
    [10, 100],
  ]) {
    column.tableSet(['a'], value)
    assert.equal(store.nodes.get('a').value, slider)
    if (value === 1) assert.equal(nodeElement(store.nodes.get('a')).style, undefined)
    else {
      assert.equal(nodeElement(store.nodes.get('a')).style.width, 270)
      assert.equal(nodeElement(store.nodes.get('a')).style.height, 270)
    }
    assert.equal(cellValue(column, row()), value)
  }
  column.set(['a'], 50)
  assert.equal(store.nodes.get('a').value, 50)
  assert.equal(cellValue(column, row()), 6)
  store.doc.destroy()
})

test('check-mark filters work without a filter text value', () => {
  const col = { type: 'bool', get: ({ rec }) => Boolean(rec.locked) }
  const rows = [
    { id: 'a', rec: { locked: true } },
    { id: 'b', rec: {} },
  ]
  assert.deepEqual(
    filterRows(rows, col, 'checked', '').map((row) => row.id),
    ['a']
  )
  assert.deepEqual(
    filterRows(rows, col, 'unchecked', '').map((row) => row.id),
    ['b']
  )
})

test('deleting an attribute is an independent undoable edit preserving its values', () => {
  const store = new MapStore()
  const field = store.addAttribute()
  store.nodes.set('a', { [field]: 'important' })
  store.setAttributeTitle(field, 'Priority')
  store.setAttributeTitle(field, '*deleted*')
  store.undo()
  assert.equal(store.attributeTitles()[field], 'Priority')
  assert.equal(store.nodes.get('a')[field], 'important')
  store.redo()
  assert.equal(store.attributeTitles()[field], '*deleted*')
  store.undo()
  store.undo()
  assert.equal(store.attributeTitles()[field], 'Att 1')
  store.doc.destroy()
})

test('ordinary map settings do not become undoable metadata edits', () => {
  const store = new MapStore()
  store.setSetting('curve', 'straight')
  store.undo()
  assert.equal(store.meta.get('settings').curve, 'straight')
  store.doc.destroy()
})
