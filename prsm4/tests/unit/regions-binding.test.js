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
import { bindSelectionStatus } from '../../src/app/selection-status.js'
import { hasCollections } from '../../src/graph/regions-model.js'

test('region descriptions follow collaborator edits and undo', () => {
  const store = new MapStore()
  const peer = new MapStore()
  const cy = cytoscape({ headless: true, styleEnabled: true })
  const binding = bindRegions(cy, store, assert.fail)
  const id = store.addRegion({ kind: 'rect', x: 0, y: 0, width: 40, height: 30 })
  Y.applyUpdate(peer.doc, Y.encodeStateAsUpdate(store.doc))
  peer.updateRegion(id, { label: 'Shared description' })
  Y.applyUpdate(store.doc, Y.encodeStateAsUpdate(peer.doc, Y.encodeStateVector(store.doc)))
  assert.equal(cy.getElementById(id).style('label'), 'Shared description')
  peer.undo()
  Y.applyUpdate(store.doc, Y.encodeStateAsUpdate(peer.doc, Y.encodeStateVector(store.doc)))
  assert.equal(cy.getElementById(id).style('label'), '')
  binding.destroy()
  cy.destroy()
  store.doc.destroy()
  peer.doc.destroy()
})

test('region descriptions keep their larger font when drawing mode changes', () => {
  const store = new MapStore()
  const cy = cytoscape({ headless: true, styleEnabled: true })
  const unbindGraph = bindGraph(cy, store)
  const binding = bindRegions(cy, store, assert.fail)
  const id = store.addRegion({ kind: 'rect', x: 0, y: 0, width: 40, height: 30, label: 'Region' })
  for (const active of [false, true, false]) {
    binding.setDrawingMode(active)
    assert.equal(cy.getElementById(id).style('font-size'), '32px')
    assert.equal(cy.getElementById(id).style('label'), 'Region')
  }
  binding.destroy()
  unbindGraph()
  cy.destroy()
  store.doc.destroy()
})

test('Collection parent deletion preserves factors and links, including undo and redo', () => {
  const store = new MapStore()
  const cy = cytoscape({ headless: true, styleEnabled: true })
  const unbindGraph = bindGraph(cy, store)
  const binding = bindRegions(cy, store, (message) => assert.fail(message))
  const a = store.addNode({ x: 0, y: 0 })
  const b = store.addNode({ x: 100, y: 0 })
  const edge = store.addEdge({ source: a, target: b })
  const id = store.addRegion({ kind: 'collection', x: 50, y: 0, memberIds: [a, b] })
  assert.equal(cy.getElementById(a).parent().id(), id)
  assert.equal(cy.getElementById(b).parent().id(), id)
  binding.setDrawingMode(true)
  assert.equal(cy.getElementById(id).grabbable(), false)
  store.removeRegions([id])
  assert.equal(cy.getElementById(a).parent().empty(), true)
  assert.equal(cy.getElementById(edge).nonempty(), true)
  store.undo()
  assert.equal(cy.getElementById(a).parent().id(), id)
  assert.equal(cy.getElementById(edge).nonempty(), true)
  store.redo()
  assert.equal(cy.getElementById(a).parent().empty(), true)
  assert.equal(cy.getElementById(edge).nonempty(), true)
  binding.destroy()
  unbindGraph()
  cy.destroy()
  store.doc.destroy()
})

test('concurrent Collection membership converges without discarding either Collection', async () => {
  const store = new MapStore()
  const cy = cytoscape({ headless: true, styleEnabled: true })
  const unbindGraph = bindGraph(cy, store)
  const warnings = []
  const binding = bindRegions(
    cy,
    store,
    (message) => assert.fail(message),
    (message) => warnings.push(message)
  )
  const a = store.addNode({ x: 0, y: 0 })
  const record = { kind: 'collection', x: 0, y: 0, memberIds: [a] }
  store.transact(() => {
    store.regions.set('z', record)
    store.regions.set('a', record)
  })
  assert.equal(cy.getElementById(a).parent().id(), 'a')
  assert.equal(store.regions.size, 2)
  await Promise.resolve()
  assert.match(warnings[0], /conflict/i)
  store.removeRegions(['a'])
  assert.equal(cy.getElementById(a).parent().id(), 'z')
  binding.destroy()
  unbindGraph()
  cy.destroy()
  store.doc.destroy()
})

test('independent Collection creations converge on both collaborators', async () => {
  const first = new MapStore()
  const second = new MapStore()
  const node = first.addNode({ x: 0, y: 0 })
  Y.applyUpdate(second.doc, Y.encodeStateAsUpdate(first.doc))
  const record = { kind: 'collection', x: 0, y: 0, memberIds: [node] }
  const a = first.addRegion(record)
  const b = second.addRegion(record)
  const firstCy = cytoscape({ headless: true, styleEnabled: true })
  const secondCy = cytoscape({ headless: true, styleEnabled: true })
  const graphA = bindGraph(firstCy, first)
  const graphB = bindGraph(secondCy, second)
  const warnings = []
  const bindingA = bindRegions(firstCy, first, assert.fail, (message) => warnings.push(message))
  const bindingB = bindRegions(secondCy, second, assert.fail, (message) => warnings.push(message))
  Y.applyUpdate(first.doc, Y.encodeStateAsUpdate(second.doc))
  Y.applyUpdate(second.doc, Y.encodeStateAsUpdate(first.doc))
  await Promise.resolve()
  assert.equal(firstCy.getElementById(node).parent().id(), [a, b].sort()[0])
  assert.equal(secondCy.getElementById(node).parent().id(), [a, b].sort()[0])
  assert.equal(first.regions.size, 2)
  assert.equal(second.regions.size, 2)
  assert.equal(warnings.length, 2)
  bindingA.destroy()
  bindingB.destroy()
  graphA()
  graphB()
  firstCy.destroy()
  secondCy.destroy()
  first.doc.destroy()
  second.doc.destroy()
})

test('a concurrent factor deletion hides an empty Collection and undo restores it', () => {
  const first = new MapStore()
  const second = new MapStore()
  const factor = first.addNode({ x: 0, y: 0 })
  Y.applyUpdate(second.doc, Y.encodeStateAsUpdate(first.doc))
  const firstCy = cytoscape({ headless: true, styleEnabled: true })
  const secondCy = cytoscape({ headless: true, styleEnabled: true })
  const graphA = bindGraph(firstCy, first)
  const graphB = bindGraph(secondCy, second)
  const bindingA = bindRegions(firstCy, first, assert.fail)
  const bindingB = bindRegions(secondCy, second, assert.fail)
  const collection = first.addRegion({ kind: 'collection', x: 0, y: 0, memberIds: [factor] })
  second.remove([factor])
  Y.applyUpdate(first.doc, Y.encodeStateAsUpdate(second.doc))
  Y.applyUpdate(second.doc, Y.encodeStateAsUpdate(first.doc))
  for (const [store, cy] of [
    [first, firstCy],
    [second, secondCy],
  ]) {
    assert.equal(cy.getElementById(collection).empty(), true)
    assert.equal(hasCollections(store.regions, store.nodes), false)
    assert.deepEqual(store.toFile().regions, [])
  }
  second.undo()
  Y.applyUpdate(first.doc, Y.encodeStateAsUpdate(second.doc))
  for (const cy of [firstCy, secondCy]) {
    assert.equal(cy.getElementById(factor).parent().id(), collection)
  }
  bindingA.destroy()
  bindingB.destroy()
  graphA()
  graphB()
  firstCy.destroy()
  secondCy.destroy()
  first.doc.destroy()
  second.doc.destroy()
})

test('an empty Collection gesture keeps its warning after the preview is removed', async () => {
  const store = new MapStore()
  const cy = cytoscape({ headless: true, styleEnabled: true })
  const status = {}
  const previousDocument = globalThis.document
  globalThis.document = { getElementById: () => status }
  try {
    bindSelectionStatus(cy, (message) => (status.textContent = message))
    const preview = cy.add({ group: 'nodes', data: { id: 'preview' }, classes: 'region' })
    const drawing = Object.assign(Object.create(DrawingMode.prototype), {
      cy,
      store,
      preview,
      active: true,
      start: { x: 0, y: 0 },
      tool: 'collection',
      options: { fill: '#b8d8ef', stroke: '#000000', strokeWidth: 2 },
      previousPanning: true,
      readOnly: () => false,
    })
    drawing.finishGesture({ position: { x: 50, y: 50 } })
    await Promise.resolve()
    assert.equal(status.textContent, 'No factors in the Collection')
    assert.equal(store.regions.size, 0)
  } finally {
    if (previousDocument === undefined) delete globalThis.document
    else globalThis.document = previousDocument
    cy.destroy()
    store.doc.destroy()
  }
})

test('Collection gestures include an empty corner of an elliptical factor bounds', async () => {
  const store = new MapStore()
  const cy = cytoscape({ headless: true, styleEnabled: true })
  const a = store.addNode({ x: 100, y: 100 })
  const b = store.addNode({ x: 220, y: 100 })
  cy.add([
    {
      data: { id: a },
      position: { x: 100, y: 100 },
    },
    {
      data: { id: b },
      position: { x: 220, y: 100 },
    },
  ])
  cy.getElementById(a).style({ shape: 'ellipse', width: 100, height: 100 })
  cy.getElementById(b).style({ shape: 'ellipse', width: 20, height: 20 })
  const drawing = Object.assign(Object.create(DrawingMode.prototype), {
    cy,
    store,
    active: true,
    start: { x: 148, y: 148 },
    tool: 'collection',
    options: { fill: '#b8d8ef', stroke: '#000000', strokeWidth: 2 },
    previousPanning: true,
    readOnly: () => false,
    setTool: () => {},
  })
  drawing.finishGesture({ position: { x: 152, y: 152 } })
  await Promise.resolve()
  assert.deepEqual([...store.regions.values()][0].memberIds, [a])
  cy.destroy()
  store.doc.destroy()
})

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

test('resizing text changes its width without changing its font or top edge', () => {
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
  resize.start('e')
  resize.preview(100, 0)
  resize.commit()
  const text = store.regions.get(id)
  assert.deepEqual([text.x, text.y, text.width, text.height, text.fontSize], [100, 10, 200, 20, 20])
  store.undo()
  assert.equal(store.regions.get(id).fontSize, 20)
  binding.destroy()
  cy.destroy()
  store.doc.destroy()
})

test('changing text size preserves width and can be undone', () => {
  const store = new MapStore()
  const cy = cytoscape({ headless: true, styleEnabled: true })
  const binding = bindRegions(cy, store, (message) => assert.fail(message))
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
    cy,
    options: {},
    selectedIds: () => [id],
    readOnly: () => false,
  })
  drawing.setOption('fontSize', 40)
  assert.deepEqual(
    [store.regions.get(id).fontSize, store.regions.get(id).width, store.regions.get(id).height],
    [40, 100, 40]
  )
  store.undo()
  assert.equal(store.regions.get(id).width, 100)
  binding.destroy()
  cy.destroy()
  store.doc.destroy()
})

test('text creation accepts both a rectangle drag and a placement click', () => {
  let panning = true
  let draft
  const cy = {
    container: () => ({ focus: () => {} }),
    userPanningEnabled: (value) => {
      if (value !== undefined) panning = value
      return panning
    },
  }
  const drawing = Object.assign(Object.create(DrawingMode.prototype), {
    active: true,
    cy,
    tool: 'text',
    options: { fontSize: 24, stroke: '#123456', fill: '#abcdef' },
    readOnly: () => false,
    nextZIndex: () => 1,
    setTool: () => (drawing.tool = ''),
    editText: (_id, record) => (draft = record),
  })
  drawing.beginGesture({ target: cy, position: { x: 120, y: 80 } })
  assert.equal(panning, false)
  drawing.finishGesture({ position: { x: 20, y: 30 } })
  assert.equal(panning, true)
  assert.deepEqual(
    [draft.kind, draft.x, draft.y, draft.width, draft.height, draft.fontSize],
    ['text', 70, 55, 100, 50, 24]
  )

  drawing.tool = 'text'
  drawing.beginGesture({ target: cy, position: { x: 10, y: 15 } })
  drawing.finishGesture({ position: { x: 10, y: 15 } })
  drawing.placeText({ target: cy, position: { x: 10, y: 15 } })
  assert.deepEqual([draft.x, draft.y, draft.width, draft.height], [10, 15, 220, 24])
  assert.equal(panning, true)
})

test('changing shape borders updates the view and can be undone', () => {
  const store = new MapStore()
  const cy = cytoscape({ headless: true, styleEnabled: true })
  const binding = bindRegions(cy, store, assert.fail)
  const factor = store.addNode({ x: 0, y: 0 })
  const ids = [
    store.addRegion({ kind: 'rect', x: 0, y: 0, width: 40, height: 30 }),
    store.addRegion({ kind: 'collection', x: 0, y: 0, memberIds: [factor] }),
    store.addRegion({ kind: 'ellipse', x: 0, y: 0, width: 40, height: 30 }),
  ]
  for (const id of ids) {
    const drawing = Object.assign(Object.create(DrawingMode.prototype), {
      store,
      options: {},
      selectedIds: () => [id],
      readOnly: () => false,
    })
    drawing.setOption('strokeDashed', true)
    assert.equal(store.regions.get(id).strokeDashed, true)
    assert.equal(cy.getElementById(id).style('border-style'), 'dashed')
    store.undo()
    assert.equal(cy.getElementById(id).style('border-style'), 'solid')
    store.redo()
    assert.equal(cy.getElementById(id).style('border-style'), 'dashed')
    drawing.setOption('strokeDashed', false)
    assert.equal(cy.getElementById(id).style('border-style'), 'solid')
  }
  binding.destroy()
  cy.destroy()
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
