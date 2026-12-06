import { test } from 'node:test'
import assert from 'node:assert/strict'
import cytoscape from 'cytoscape'
import * as Y from 'yjs'
import { MapStore } from '../../src/graph/store.js'
import { bindRegions } from '../../src/graph/regions-binding.js'
import { bindGraph } from '../../src/graph/binding.js'
import { createDefaultMap } from '../../src/graph/defaults.js'
import { DrawingResize } from '../../src/app/drawing-resize.js'
import { DrawingMode } from '../../src/app/drawing-mode.js'

test('different unrounded shapes do not share an incorrect renderer texture key', () => {
  const store = new MapStore()
  const cy = cytoscape({ headless: true, styleEnabled: true })
  const binding = bindRegions(cy, store, (message) => assert.fail(message))
  binding.setDrawingMode(true)
  const small = store.addRegion({
    kind: 'rect',
    x: 0,
    y: 0,
    width: 10,
    height: 10,
    fill: '#b8d8ef',
  })
  const large = store.addRegion({
    kind: 'rect',
    x: 0,
    y: 0,
    width: 200,
    height: 100,
    fill: '#b8d8ef',
  })
  const ellipse = store.addRegion({
    kind: 'ellipse',
    x: 0,
    y: 0,
    width: 10,
    height: 10,
    fill: '#b8d8ef',
  })
  const nodes = [small, large, ellipse].map((id) => cy.getElementById(id))
  nodes.forEach((node) => node.width())
  assert.equal(new Set(nodes.map((node) => node[0]._private.nodeKey)).size, 3)
  binding.destroy()
  cy.destroy()
  store.doc.destroy()
})

test('region binding follows shared edits, undo and drawing mode', () => {
  const store = new MapStore()
  const peer = new MapStore()
  const cy = cytoscape({ headless: true, styleEnabled: true })
  const binding = bindRegions(cy, store, (message) => assert.fail(message))
  const id = peer.addRegion({
    kind: 'rect',
    x: 10,
    y: 20,
    width: 30,
    height: 40,
    fill: '#ff0000',
    stroke: '#000000',
    zIndex: 0,
  })
  Y.applyUpdate(store.doc, Y.encodeStateAsUpdate(peer.doc))
  let node = cy.getElementById(id)
  assert.equal(node.hasClass('region'), true)
  assert.equal(node.style('events'), 'no')
  assert.equal(node.selectable(), false)
  binding.setDrawingMode(true)
  assert.equal(node.style('events'), 'yes')
  assert.equal(node.selectable(), true)
  store.moveRegions({ [id]: { x: 50, y: 60 } })
  assert.deepEqual(node.position(), { x: 50, y: 60 })
  store.undo()
  assert.deepEqual(node.position(), { x: 10, y: 20 })
  store.removeRegions([id])
  assert.equal(cy.getElementById(id).empty(), true)
  store.undo()
  node = cy.getElementById(id)
  assert.equal(node.hasClass('region'), true)
  binding.setDrawingMode(false)
  assert.equal(node.style('events'), 'no')
  binding.destroy()
  cy.destroy()
  store.doc.destroy()
  peer.doc.destroy()
})

test('a region ID collision never replaces an existing graph element', () => {
  const store = new MapStore()
  const cy = cytoscape({
    headless: true,
    styleEnabled: true,
    elements: [{ data: { id: 'same', label: 'Factor' } }],
  })

  const errors = []
  const binding = bindRegions(cy, store, (message) => errors.push(message))
  store.transact(() => store.regions.set('same', { kind: 'rect', x: 0, y: 0 }))
  assert.equal(cy.getElementById('same').data('label'), 'Factor')
  assert.match(errors[0], /conflicts/)
  store.transact(() => store.regions.delete('same'))
  assert.equal(cy.getElementById('same').data('label'), 'Factor')
  binding.destroy()
  cy.destroy()
  store.doc.destroy()
})

test('group members cannot intercept the group and become editable after ungrouping', () => {
  const store = new MapStore()
  const cy = cytoscape({ headless: true, styleEnabled: true })
  const binding = bindRegions(cy, store, (message) => assert.fail(message))
  const a = store.addRegion({ kind: 'rect', x: 0, y: 0, width: 10, height: 10 })
  const b = store.addRegion({ kind: 'rect', x: 20, y: 0, width: 10, height: 10 })
  binding.setDrawingMode(true)
  const group = store.groupRegions([a, b])
  assert.equal(cy.getElementById(a).style('events'), 'no')
  assert.equal(cy.getElementById(b).selectable(), false)
  assert.equal(cy.getElementById(group).style('events'), 'yes')
  store.ungroupRegion(group)
  assert.equal(cy.getElementById(a).style('events'), 'yes')
  assert.equal(cy.getElementById(b).selectable(), true)
  store.undo()
  assert.equal(cy.getElementById(a).style('events'), 'no')
  binding.destroy()
  cy.destroy()
  store.doc.destroy()
})

test('map replacement can reuse an ID across a factor and drawing', () => {
  const store = new MapStore()
  const cy = cytoscape({ headless: true, styleEnabled: true })
  const graph = bindGraph(cy, store)
  const drawing = bindRegions(cy, store, (message) => assert.fail(message))
  const file = createDefaultMap()
  file.nodes.push({ id: 'same', label: 'Factor', x: 0, y: 0 })
  store.loadFile(file)
  file.nodes = []
  file.regions = [{ id: 'same', kind: 'rect', x: 0, y: 0, width: 10, height: 10 }]
  store.loadFile(file)
  assert.equal(cy.getElementById('same').hasClass('region'), true)
  file.regions = []
  file.nodes = [{ id: 'same', label: 'Replacement', x: 0, y: 0 }]
  store.loadFile(file)
  assert.equal(cy.getElementById('same').hasClass('region'), false)
  assert.equal(cy.getElementById('same').data('label'), 'Replacement')
  drawing.destroy()
  graph()
  cy.destroy()
  store.doc.destroy()
})

test('resizing a line keeps the opposite endpoint fixed despite its stroke', () => {
  const store = new MapStore()
  const cy = cytoscape({ headless: true, styleEnabled: true })
  const binding = bindRegions(cy, store, (message) => assert.fail(message))
  const id = store.addRegion({
    kind: 'line',
    x: 50,
    y: 25,
    width: 100,
    height: 50,
    x1: 0,
    y1: 0,
    x2: 100,
    y2: 50,
    strokeWidth: 4,
  })
  binding.setDrawingMode(true)
  cy.getElementById(id).select()
  const resize = Object.assign(Object.create(DrawingResize.prototype), {
    cy,
    store,
    drawing: { active: true, tool: '', readOnly: () => false, binding },
    schedule: () => {},
  })
  resize.start('se')
  resize.preview(20, 10)
  resize.commit()
  const line = store.regions.get(id)
  assert.deepEqual([line.x1, line.y1, line.x2, line.y2], [0, 0, 120, 60])
  binding.destroy()
  cy.destroy()
  store.doc.destroy()
})

test('resizing text from an edge changes its font and bounds proportionally', () => {
  const store = new MapStore()
  const cy = cytoscape({ headless: true, styleEnabled: true })
  const binding = bindRegions(cy, store, (message) => assert.fail(message))
  const id = store.addRegion({
    kind: 'text',
    text: 'Example',
    x: 50,
    y: 25,
    width: 100,
    height: 50,
    fontSize: 20,
  })
  binding.setDrawingMode(true)
  cy.getElementById(id).select()
  const resize = Object.assign(Object.create(DrawingResize.prototype), {
    cy,
    store,
    drawing: { active: true, tool: '', readOnly: () => false, binding },
    schedule: () => {},
  })
  resize.start('s')
  resize.preview(0, 50)
  resize.commit()
  const text = store.regions.get(id)
  assert.deepEqual([text.x, text.y, text.width, text.height, text.fontSize], [50, 50, 200, 100, 40])
  store.undo()
  assert.equal(store.regions.get(id).fontSize, 20)
  binding.destroy()
  cy.destroy()
  store.doc.destroy()
})

test('changing text size clears stale measured bounds and can be undone', () => {
  const store = new MapStore()
  const id = store.addRegion({
    kind: 'text',
    text: 'Example',
    x: 0,
    y: 0,
    width: 100,
    height: 50,
    fontSize: 20,
  })
  const drawing = Object.assign(Object.create(DrawingMode.prototype), {
    store,
    options: {},
    selectedIds: () => [id],
    readOnly: () => false,
  })
  drawing.setOption('fontSize', 40)
  assert.deepEqual(
    [store.regions.get(id).fontSize, store.regions.get(id).width, store.regions.get(id).height],
    [40, undefined, undefined]
  )
  store.undo()
  assert.equal(store.regions.get(id).width, 100)
  store.doc.destroy()
})

test('selected text shows a whole font size of at least five without changing the record', () => {
  const controls = {
    'drawing-width': { type: 'number' },
    'drawing-font-size': { type: 'number' },
    'drawing-dashed': { type: 'checkbox' },
    'drawing-axis': { type: 'checkbox' },
    'drawing-stroke': { firstElementChild: { tagName: 'INPUT' } },
  }
  const originalDocument = globalThis.document
  globalThis.document = { getElementById: (id) => controls[id] }
  try {
    const drawing = Object.assign(Object.create(DrawingMode.prototype), { options: {} })
    for (const [fontSize, expected] of [
      [18.6, 19],
      [3.2, 5],
      [5, 5],
    ]) {
      const rec = { kind: 'text', fontSize }
      drawing.loadSelectedOptions(rec)
      assert.equal(controls['drawing-font-size'].value, expected)
      assert.equal(rec.fontSize, fontSize)
    }
  } finally {
    if (originalDocument === undefined) delete globalThis.document
    else globalThis.document = originalDocument
  }
})

test('axis locking rotates existing lines about their centre and can be undone', () => {
  const store = new MapStore()
  const lines = [
    { x1: 0, y1: 0, x2: 6, y2: 8 },
    { x1: 10, y1: 10, x2: 0, y2: 0 },
    { x1: 10, y1: 2, x2: 0, y2: 4 },
  ]
  for (const endpoints of lines) {
    const id = store.addRegion({
      kind: 'line',
      x: (endpoints.x1 + endpoints.x2) / 2,
      y: (endpoints.y1 + endpoints.y2) / 2,
      width: Math.abs(endpoints.x2 - endpoints.x1),
      height: Math.abs(endpoints.y2 - endpoints.y1),
      ...endpoints,
    })
    const drawing = Object.assign(Object.create(DrawingMode.prototype), {
      store,
      options: {},
      selectedIds: () => [id],
      readOnly: () => false,
    })
    const before = store.regions.get(id)
    drawing.setOption('axisLocked', true)
    const after = store.regions.get(id)
    assert.deepEqual([after.x, after.y], [before.x, before.y])
    assert.ok(
      Math.abs(
        Math.hypot(after.x2 - after.x1, after.y2 - after.y1) -
          Math.hypot(before.x2 - before.x1, before.y2 - before.y1)
      ) < 1e-10
    )
    assert.equal(
      after.height === 0,
      Math.abs(before.x2 - before.x1) >= Math.abs(before.y2 - before.y1)
    )
    store.undo()
    assert.deepEqual(
      [
        store.regions.get(id).x1,
        store.regions.get(id).y1,
        store.regions.get(id).x2,
        store.regions.get(id).y2,
      ],
      [before.x1, before.y1, before.x2, before.y2]
    )
    drawing.setOption('axisLocked', false)
    assert.deepEqual(
      [
        store.regions.get(id).x1,
        store.regions.get(id).y1,
        store.regions.get(id).x2,
        store.regions.get(id).y2,
      ],
      [before.x1, before.y1, before.x2, before.y2]
    )
  }
  store.doc.destroy()
})

test('checking circle makes a selected ellipse circular and undo restores it', () => {
  const store = new MapStore()
  const id = store.addRegion({ kind: 'ellipse', x: 10, y: 20, width: 40, height: 20 })
  const drawing = Object.assign(Object.create(DrawingMode.prototype), {
    store,
    options: {},
    selectedIds: () => [id],
    readOnly: () => false,
  })
  drawing.setOption('circle', true)
  assert.deepEqual([store.regions.get(id).width, store.regions.get(id).height], [40, 40])
  store.undo()
  assert.deepEqual([store.regions.get(id).width, store.regions.get(id).height], [40, 20])
  store.doc.destroy()
})

test('cancelling an unfinished creation removes its preview and restores panning', () => {
  let panning = false
  let removed = false
  const drawing = Object.assign(Object.create(DrawingMode.prototype), {
    cy: { userPanningEnabled: (value) => (panning = value) },
    start: { x: 1, y: 1 },
    previousPanning: true,
    preview: { remove: () => (removed = true) },
  })
  drawing.cancelCreation()
  assert.equal(panning, true)
  assert.equal(removed, true)
  assert.equal(drawing.start, null)
  assert.equal(drawing.preview, null)
})

test('a remote edit cancels a resize and restores the shared geometry', () => {
  const store = new MapStore()
  const peer = new MapStore()
  const cy = cytoscape({ headless: true, styleEnabled: true })
  const binding = bindRegions(cy, store, (message) => assert.fail(message))
  const id = store.addRegion({ kind: 'rect', x: 10, y: 20, width: 20, height: 20 })
  Y.applyUpdate(peer.doc, Y.encodeStateAsUpdate(store.doc))
  binding.setDrawingMode(true)
  cy.getElementById(id).select()
  const resize = Object.assign(Object.create(DrawingResize.prototype), {
    cy,
    store,
    drawing: { active: true, tool: '', readOnly: () => false, binding },
    schedule: () => {},
  })
  resize.start('se')
  resize.preview(10, 10)
  peer.moveRegions({ [id]: { x: 80, y: 90 } })
  Y.applyUpdate(store.doc, Y.encodeStateAsUpdate(peer.doc, Y.encodeStateVector(store.doc)))
  const status = {}
  const originalDocument = globalThis.document
  globalThis.document = { getElementById: () => status }
  try {
    resize.commit()
    assert.match(status.textContent, /resize cancelled/)
    assert.deepEqual(cy.getElementById(id).position(), { x: 80, y: 90 })
    assert.equal(store.regions.get(id).width, 20)
  } finally {
    globalThis.document = originalDocument
    binding.destroy()
    cy.destroy()
    store.doc.destroy()
    peer.doc.destroy()
  }
})
