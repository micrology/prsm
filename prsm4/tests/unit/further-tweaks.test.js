import { test } from 'node:test'
import assert from 'node:assert/strict'
import cytoscape from 'cytoscape'
import { MapStore } from '../../src/graph/store.js'
import { bindGraph } from '../../src/graph/binding.js'
import { bindRegions } from '../../src/graph/regions-binding.js'
import { clusterBy } from '../../src/graph/cluster.js'

globalThis.window = {}
const { Analysis, analysisStatus } = await import('../../src/app/analysis.js')
const { History, describeRecords } = await import('../../src/app/history.js')
const { StyleEditor } = await import('../../src/graph/styleeditor.js')
globalThis.Path2D = class {}
const { thumbBounds, Badges } = await import('../../src/app/badges.js')

test('analysis scales each original factor dimension from one to two times', () => {
  const store = new MapStore()
  const a = store.addNode({
    x: 0,
    y: 0,
    overrides: { width: 40, height: 30 },
  })
  const b = store.addNode({
    x: 100,
    y: 0,
    overrides: { width: 60, height: 20 },
  })
  const edge = store.addEdge({ source: a, target: b })
  const cy = cytoscape({ headless: true, styleEnabled: true })
  const unbind = bindGraph(cy, store)
  const analysis = { store, cy }
  store.setSetting('sizing', 'Inputs')
  Analysis.prototype.size.call(analysis)
  assert.equal(cy.getElementById(a).numericStyle('width'), 40)
  assert.equal(cy.getElementById(a).numericStyle('height'), 30)
  assert.equal(cy.getElementById(b).numericStyle('width'), 120)
  assert.equal(cy.getElementById(b).numericStyle('height'), 40)
  store.remove([], [edge])
  Analysis.prototype.size.call(analysis)
  assert.equal(cy.getElementById(a).numericStyle('width'), 40)
  assert.equal(cy.getElementById(a).numericStyle('height'), 30)
  assert.equal(cy.getElementById(b).numericStyle('width'), 60)
  assert.equal(cy.getElementById(b).numericStyle('height'), 20)
  store.setSetting('sizing', 'Equal')
  Analysis.prototype.size.call(analysis)
  assert.equal(cy.getElementById(a).numericStyle('width'), 60)
  assert.equal(cy.getElementById(a).numericStyle('height'), 30)
  assert.equal(cy.getElementById(b).numericStyle('width'), 60)
  assert.equal(cy.getElementById(b).numericStyle('height'), 30)
  unbind()
  cy.destroy()
  store.doc.destroy()
})

test('analysis measures label-sized factors without applying NaN styles', () => {
  const store = new MapStore()
  const a = store.addNode({ label: 'Alpha', style: 'group0', x: 0, y: 0 })
  const b = store.addNode({ label: 'Beta factor', style: 'group0', x: 100, y: 0 })
  store.addEdge({ source: a, target: b })
  store.setStyle('group0', { kind: 'node', name: '', css: { width: 'label', height: 'label' } })
  const cy = cytoscape({ headless: true, styleEnabled: true })
  const unbind = bindGraph(cy, store)
  const warnings = []
  const originalWarn = console.warn
  console.warn = (...args) => warnings.push(args.join(' '))
  try {
    store.setSetting('sizing', 'Inputs')
    Analysis.prototype.size.call({ store, cy })
    assert.equal(Number.isNaN(cy.getElementById(a).numericStyle('width')), false)
    assert.equal(Number.isNaN(cy.getElementById(b).numericStyle('width')), false)
    assert.equal(
      warnings.some((warning) => warning.includes('width: NaN')),
      false
    )
  } finally {
    console.warn = originalWarn
    unbind()
    cy.destroy()
    store.doc.destroy()
  }
})

test('factor sizing and clustering do not change drawing regions', () => {
  const store = new MapStore()
  store.addNode({ x: 0, y: 0 })
  const region = store.addRegion({ kind: 'rect', x: 20, y: 20, width: 40, height: 30 })
  const cy = cytoscape({ headless: true, styleEnabled: true })
  const unbind = bindGraph(cy, store)
  const drawing = bindRegions(cy, store, (message) => assert.fail(message))
  store.setSetting('sizing', 'Equal')
  Analysis.prototype.size.call({ store, cy })
  assert.equal(cy.getElementById(region).numericStyle('width'), 40)
  clusterBy(store, 'style')
  assert.equal(cy.getElementById(region).numericStyle('width'), 40)
  drawing.destroy()
  unbind()
  cy.destroy()
  store.doc.destroy()
})

test('active analysis follows selection and clears when no starting factor remains', async (t) => {
  const originals = new Map([
    ['document', Object.getOwnPropertyDescriptor(globalThis, 'document')],
    ['window', Object.getOwnPropertyDescriptor(globalThis, 'window')],
  ])
  t.after(() => {
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor)
      else delete globalThis[name]
    }
  })
  const radios = {
    radius: [
      { value: 'All', checked: false },
      { value: '1', checked: true },
    ],
    stream: [{ value: 'All', checked: true }],
    paths: [{ value: 'All', checked: true }],
  }
  const errMsg = {
    style: {},
    classList: { add() {}, remove() {} },
    addEventListener() {},
    textContent: '',
  }
  const statusBar = { textContent: '' }
  globalThis.document = {
    body: {},
    querySelector(selector) {
      const name = selector.match(/name="([^"]+)"/)?.[1]
      const mode = radios[name]
      if (!mode) return null
      if (selector.includes(':checked')) return mode.find((radio) => radio.checked)
      const value = selector.match(/value="([^"]+)"/)?.[1]
      return mode.find((radio) => radio.value === value)
    },
    querySelectorAll: () => [],
    getElementById: (id) => ({ errMsg, statusBar })[id],
  }
  globalThis.window = {
    getComputedStyle: () => ({
      getPropertyValue: () => '#fc0',
    }),
  }
  const cy = cytoscape({ headless: true, styleEnabled: true })
  t.after(() => cy.destroy())
  const a = cy.add({ data: { id: 'a', label: 'Alpha' } })
  const b = cy.add({ data: { id: 'b', label: 'Beta' } })
  const c = cy.add({ data: { id: 'c', label: 'Gamma' } })
  cy.add([
    { data: { id: 'ab', source: a.id(), target: b.id() } },
    { data: { id: 'bc', source: b.id(), target: c.id() } },
  ])
  a.select()
  const analysis = {
    cy,
    roots: [],
    selectionPending: false,
    showingStatus: false,
    values: Analysis.prototype.values,
    choose: Analysis.prototype.choose,
    filter: Analysis.prototype.filter,
    showStatus: Analysis.prototype.showStatus,
    onSelectionChange: Analysis.prototype.onSelectionChange,
  }
  analysis.choose()
  assert.equal(c.hasClass('analysisHidden'), true)
  b.select()
  analysis.onSelectionChange()
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(c.hasClass('analysisHidden'), false)
  assert.equal(statusBar.textContent, 'Showing factors 1 link away from Alpha and Beta')
  a.unselect()
  b.unselect()
  analysis.onSelectionChange()
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(radios.radius.find((radio) => radio.value === 'All').checked, true)
  assert.equal(errMsg.textContent, 'A factor needs to be selected')
  assert.equal(statusBar.textContent, '')
  assert.equal(c.hasClass('analysisHidden'), false)
})

test('analysis status describes each active radio set', () => {
  const cy = cytoscape({
    headless: true,
    styleEnabled: true,
    elements: [{ data: { id: 'a', label: 'Alpha' } }, { data: { id: 'b', label: 'Beta' } }],
  })
  const roots = cy.nodes()
  assert.equal(
    analysisStatus({ radius: '2', stream: 'upstream', paths: 'shortestPath' }, roots),
    'Showing factors 2 links away from Alpha and Beta; showing factors upstream from Alpha and Beta; showing shortest path between Alpha and Beta'
  )
  assert.equal(analysisStatus({ radius: 'All', stream: 'All', paths: 'All' }, roots), '')
  cy.destroy()
})

test('history records reactions but not position-only changes', () => {
  const store = new MapStore()
  const id = store.addNode({ label: 'Factor A', x: 0, y: 0 })
  const history = new History({ store, room: 'test', withUI: false })
  const actions = []
  history.log = (action) => actions.push(action)
  store.moveNodes({ [id]: { x: 10, y: 10 } })
  assert.deepEqual(actions, [])
  store.transact((transaction) => {
    transaction.meta.set('reaction', { side: 'down', added: true, label: 'Factor A' })
    store.update('nodes', id, { thumbDown: [42] })
  })
  assert.deepEqual(actions, ["added a thumbs down reaction to 'Factor A'"])
  store.update('nodes', id, { label: 'Renamed' })
  assert.equal(actions[1], "edited factor 'Renamed'")
  store.doc.destroy()
})

test('history ignores factor and link note edits but records other simultaneous changes', () => {
  const store = new MapStore()
  const a = store.addNode({ label: 'A', x: 0, y: 0 })
  const b = store.addNode({ label: 'B', x: 100, y: 0 })
  const edge = store.addEdge({ source: a, target: b, label: 'Link' })
  const history = new History({ store, room: 'test', withUI: false })
  const actions = []
  history.log = (action) => actions.push(action)
  store.update('nodes', a, { note: { ops: [{ insert: 'one' }] } })
  store.update('nodes', a, { note: { ops: [{ insert: 'one two' }] } })
  store.update('edges', edge, { note: { ops: [{ insert: 'link note' }] } })
  store.update('edges', edge, { note: undefined })
  assert.deepEqual(actions, [])
  store.update('nodes', a, { note: { ops: [{ insert: 'changed' }] }, label: 'Renamed' })
  assert.deepEqual(actions, ["edited factor 'Renamed'"])
  store.doc.destroy()
})

test('network settings history describes each changed control', () => {
  const store = new MapStore()
  const history = new History({ store, room: 'test', withUI: false })
  const actions = []
  history.log = (action) => actions.push(action)
  store.setSetting('background', 'rgba(0, 0, 0, 0.5)')
  store.setSetting('curve', 'Straight')
  store.setSetting('snapToGrid', true)
  store.setSetting('showNotes', false)
  store.setSetting('voting', true)
  store.setSetting('legend', true)
  assert.deepEqual(actions, [
    'changed the map background colour',
    'changed the link style to straight',
    'enabled snap to grid',
    'hid note indicators',
    'showed reactions',
    'showed the legend',
  ])
  store.doc.destroy()
})

test('history names edited factor and link styles with a fallback for unnamed styles', () => {
  const store = new MapStore()
  store.setStyle('group0', { kind: 'node', name: 'Pressure', css: {} })
  store.setStyle('edge0', { kind: 'edge', name: 'Influence', css: {} })
  store.setStyle('group1', { kind: 'node', name: '', css: {} })
  const history = new History({ store, room: 'test', withUI: false })
  const actions = []
  history.log = (action) => actions.push(action)
  store.setStyle('group0', { kind: 'node', name: 'Pressure', css: { shape: 'triangle' } })
  store.setStyle('edge0', { kind: 'edge', name: 'Influence', css: { width: 3 } })
  store.setStyle('group1', { kind: 'node', name: '', css: { shape: 'ellipse' } })
  assert.deepEqual(actions, [
    'edited the Pressure factor style',
    'edited the Influence link style',
    'edited a style',
  ])
  store.doc.destroy()
})

test('style dialog previews log once on save and never on cancellation', () => {
  const store = new MapStore()
  const original = { kind: 'node', name: 'Pressure', css: { 'border-width': 0 } }
  store.setStyle('group0', original)
  const history = new History({ store, room: 'test', withUI: false })
  const events = []
  history.log = (action, state) => events.push({ action, state })
  const editor = { view: { store }, single: true }
  history.beginStyleEdit({ id: 'group0', style: structuredClone(original) })
  StyleEditor.prototype.setStyle.call(editor, 'group0', {
    ...original,
    css: { 'border-width': 1 },
  })
  StyleEditor.prototype.setStyle.call(editor, 'group0', original)
  assert.equal(events.length, 0)
  store.addNode({ label: 'Unrelated', x: 0, y: 0 })
  history.finishStyleEdit(true)
  assert.equal(events.length, 2)
  assert.equal(events[1].action, 'edited the Pressure factor style')
  assert.deepEqual(events[1].state.styles.group0, original)
  assert.equal(events[1].state.nodes.length, 1)
  history.beginStyleEdit({ id: 'group0', style: original })
  StyleEditor.prototype.setStyle.call(editor, 'group0', {
    ...original,
    css: { 'border-width': 2 },
  })
  StyleEditor.prototype.setStyle.call(editor, 'group0', original)
  history.finishStyleEdit(false)
  assert.equal(events.length, 2)
  history.beginStyleEdit({ id: 'group0', style: original })
  history.finishStyleEdit(true)
  assert.equal(events.length, 2)
  const linkStyle = { kind: 'edge', name: 'Influence', css: { width: 1 } }
  store.setStyle('edge0', linkStyle)
  const count = events.length
  history.beginStyleEdit({ id: 'edge0', style: structuredClone(linkStyle) })
  StyleEditor.prototype.setStyle.call(editor, 'edge0', { ...linkStyle, name: 'New name' })
  StyleEditor.prototype.setStyle.call(editor, 'edge0', {
    ...linkStyle,
    name: 'New name',
    css: { width: 3 },
  })
  history.finishStyleEdit(true)
  assert.equal(events.length, count + 1)
  assert.equal(events.at(-1).action, 'edited the New name link style')
  assert.deepEqual(events.at(-1).state.styles.edge0, linkStyle)
  store.doc.destroy()
})

test('history names the endpoints when a link is added', () => {
  const store = new MapStore()
  const source = store.addNode({ label: 'Stephen', x: 0, y: 0 })
  const target = store.addNode({ label: 'Andrew', x: 100, y: 0 })
  const history = new History({ store, room: 'test', withUI: false })
  const actions = []
  history.log = (action) => actions.push(action)
  store.addEdge({ source, target })
  assert.deepEqual(actions, ["added a link from 'Stephen' to 'Andrew'"])
  const long = store.addNode({
    label: 'Long\nfactor name that exceeds twenty-five characters',
    x: 0,
    y: 0,
  })
  const blank = store.addNode({ x: 0, y: 0 })
  store.addEdge({ source: long, target, label: 'Influence' })
  assert.equal(actions.at(-1), "added a link from 'Long factor name that exc...' to 'Andrew'")
  store.addEdge({ source: blank, target })
  assert.equal(actions.at(-1), 'added a link')
  const edges = new Map([
    ['one', { source, target }],
    ['two', { source: target, target: source }],
  ])
  assert.deepEqual(describeRecords('edges', new Map(), edges, new Set(edges.keys()), store.nodes), [
    'added 2 links',
  ])
  store.doc.destroy()
})

test('history identifies deleted factors and links, including links attached to deleted factors', () => {
  const store = new MapStore()
  const apple = store.addNode({ label: 'Apple', x: 0, y: 0 })
  const orange = store.addNode({ label: 'Orange', x: 100, y: 0 })
  const history = new History({ store, room: 'test', withUI: false })
  const actions = []
  history.log = (action) => actions.push(action)
  let link = store.addEdge({ source: apple, target: orange })
  store.remove([], [link])
  assert.equal(actions.at(-1), "deleted the link from 'Apple' to 'Orange'")
  link = store.addEdge({ source: apple, target: orange, label: 'Fruit link' })
  store.remove([], [link])
  assert.equal(actions.at(-1), "deleted link 'Fruit link'")
  store.addEdge({ source: apple, target: orange })
  store.remove([apple])
  assert.equal(actions.at(-1), "deleted factor 'Apple', deleted the link from 'Apple' to 'Orange'")
  store.remove([orange])
  assert.equal(actions.at(-1), "deleted factor 'Orange'")
  store.doc.destroy()
})

test('history records successful undo and redo with snapshots, but not empty operations', () => {
  const store = new MapStore()
  const history = new History({ store, room: 'test', withUI: false })
  const events = []
  history.log = (action, state) => events.push({ action, state })
  store.undo()
  store.redo()
  assert.equal(events.length, 0)
  const id = store.addNode({ label: 'Apple', x: 0, y: 0 })
  store.undoManager.stopCapturing()
  store.update('nodes', id, { label: 'Orange' })
  store.undo()
  assert.equal(events.at(-1).action, 'undid the last change')
  assert.equal(events.at(-1).state.nodes[0].label, 'Orange')
  assert.equal(store.nodes.get(id).label, 'Apple')
  store.redo()
  assert.equal(events.at(-1).action, 'redid the last change')
  assert.equal(events.at(-1).state.nodes[0].label, 'Apple')
  assert.equal(store.nodes.get(id).label, 'Orange')
  const count = events.length
  store.redo()
  assert.equal(events.length, count)
  store.doc.destroy()
})

test('history does not record an undo whose captured changes cancel out', () => {
  const store = new MapStore()
  const history = new History({ store, room: 'test', withUI: false })
  const actions = []
  history.log = (action) => actions.push(action)
  const id = store.addNode({ label: 'Temporary', x: 0, y: 0 })
  store.remove([id])
  const count = actions.length
  store.undo()
  assert.equal(actions.length, count)
  store.doc.destroy()
})

test('history skips full snapshots for notes, moves, and history-only updates', () => {
  const store = new MapStore()
  for (let i = 0; i < 40; i++) store.addNode({ label: `N${i}`, x: i, y: 0 })
  const id = [...store.nodes.keys()][0]
  let toFileCount = 0
  const originalToFile = store.toFile.bind(store)
  store.toFile = (...args) => {
    toFileCount++
    return originalToFile(...args)
  }
  const history = new History({ store, room: 'hist-perf', withUI: false })
  let snapshotCount = 0
  const originalSnapshot = history.snapshotFile.bind(history)
  history.snapshotFile = () => {
    snapshotCount++
    return originalSnapshot()
  }
  let advanceCount = 0
  const originalAdvance = history.advanceBefore.bind(history)
  history.advanceBefore = (tr) => {
    advanceCount++
    return originalAdvance(tr)
  }
  const baselineToFile = toFileCount
  const baselineAdvance = advanceCount
  for (let i = 0; i < 25; i++) {
    store.update('nodes', id, { note: { ops: [{ insert: `note ${i}\n` }] } })
  }
  store.moveNodes({ [id]: { x: 99, y: 99 } })
  assert.equal(toFileCount, baselineToFile)
  assert.equal(snapshotCount, 0)
  assert.equal(advanceCount, baselineAdvance + 26)
  const actions = []
  history.log = (action, state) => actions.push({ action, state })
  store.update('nodes', id, { label: 'Renamed' })
  assert.equal(actions.length, 1)
  assert.equal(actions[0].action, "edited factor 'Renamed'")
  assert.equal(snapshotCount, 1)
  assert.equal(toFileCount, baselineToFile)
  const advancesAfterEdit = advanceCount
  store.doc.transact(() => {
    store.history.push([{ time: Date.now(), user: 'tester', action: 'manual history entry' }])
  })
  assert.equal(advanceCount, advancesAfterEdit)
  assert.equal(snapshotCount, 1)
  store.doc.destroy()
})

test('history keeps remote baselines for the next local rollback snapshot', () => {
  const store = new MapStore()
  const id = store.addNode({ label: 'Local', x: 0, y: 0 })
  const history = new History({ store, room: 'remote-hist', withUI: false })
  const events = []
  history.log = (action, state) => events.push({ action, state })
  store.transact(() => {
    const rec = store.nodes.get(id)
    store.nodes.set(id, { ...rec, label: 'From collaborator', note: { ops: [{ insert: 'hi\n' }] } })
  }, 'remote')
  assert.equal(events.length, 0)
  store.update('nodes', id, { label: 'Mine' })
  assert.equal(events.length, 1)
  assert.equal(events[0].action, "edited factor 'Mine'")
  const snap = events[0].state.nodes.find((node) => node.id === id)
  assert.equal(snap.label, 'From collaborator')
  assert.deepEqual(snap.note, { ops: [{ insert: 'hi\n' }] })
  store.doc.destroy()
})

test('history registers rollback snapshots before publishing log entries', async () => {
  const store = new MapStore()
  const history = new History({ store, room: 'snap-order', withUI: false })
  const storage = new Map()
  history.key = (time) => `snap-order${time}`
  const localForage = await import('localforage')
  const originalSet = localForage.default.setItem
  const originalGet = localForage.default.getItem
  const originalRemove = localForage.default.removeItem
  localForage.default.setItem = async (key, value) => {
    storage.set(key, value)
  }
  localForage.default.getItem = async (key) => storage.get(key) ?? null
  localForage.default.removeItem = async (key) => {
    storage.delete(key)
  }
  try {
    let sawSnapshotOnPublish = false
    store.history.observe(() => {
      const rec = store.history.toArray().at(-1)
      if (rec && history.rollbacks.has(rec.time)) sawSnapshotOnPublish = true
    })
    store.addNode({ label: 'One', x: 0, y: 0 })
    assert.equal(sawSnapshotOnPublish, true)
    assert.equal(history.rollbacks.size, 1)
    const time = [...history.rollbacks.keys()][0]
    assert.equal(await history.loadSnapshot(time), history.rollbacks.get(time))
  } finally {
    localForage.default.setItem = originalSet
    localForage.default.getItem = originalGet
    localForage.default.removeItem = originalRemove
  }
  store.doc.destroy()
})

test('rolling back stores a snapshot so the rollback can itself be rolled back', async () => {
  const store = new MapStore()
  const a = store.addNode({ label: 'Keep', x: 0, y: 0 })
  const history = new History({ store, room: 'undo-rb', withUI: false })
  const storage = new Map()
  const localForage = await import('localforage')
  const originalSet = localForage.default.setItem
  const originalGet = localForage.default.getItem
  const originalRemove = localForage.default.removeItem
  localForage.default.setItem = async (key, value) => {
    storage.set(key, value)
  }
  localForage.default.getItem = async (key) => storage.get(key) ?? null
  localForage.default.removeItem = async (key) => {
    storage.delete(key)
  }
  const originalConfirm = globalThis.confirm
  const originalDocument = globalThis.document
  const originalWindow = globalThis.window
  globalThis.confirm = () => true
  // alertMsg touches the DOM; keep rollback unit-testable in Node.
  const fakeEl = () => ({
    style: {},
    classList: {
      add() {},
      remove() {},
      contains() {
        return false
      },
    },
    textContent: '',
    append() {},
    addEventListener() {},
  })
  globalThis.document = {
    body: fakeEl(),
    getElementById: () => fakeEl(),
  }
  globalThis.window = {
    ...originalWindow,
    getComputedStyle: () => ({ getPropertyValue: () => '#000' }),
  }
  try {
    const removed = store.addNode({ label: 'Remove me', x: 10, y: 0 })
    assert.equal(store.nodes.size, 2)
    const addTime = store.history.toArray().at(-1).time
    assert.equal(history.rollbacks.has(addTime), true)
    await history.rollback(addTime)
    assert.equal(store.nodes.has(removed), false)
    assert.equal(store.nodes.has(a), true)
    const rollbackRec = store.history.toArray().at(-1)
    assert.match(rollbackRec.action, /rolled back the map/)
    assert.equal(history.rollbacks.has(rollbackRec.time), true)
    await history.rollback(rollbackRec.time)
    assert.equal(store.nodes.has(removed), true)
    assert.equal(store.nodes.get(removed).label, 'Remove me')
  } finally {
    globalThis.confirm = originalConfirm
    globalThis.document = originalDocument
    globalThis.window = originalWindow
    localForage.default.setItem = originalSet
    localForage.default.getItem = originalGet
    localForage.default.removeItem = originalRemove
  }
  store.doc.destroy()
})

test('clusters use normal created and modified stamps', () => {
  const store = new MapStore()
  store.userName = 'User'
  store.addNode({ style: 'group0', x: 0, y: 0 })
  store.addNode({ style: 'group0', x: 10, y: 0 })
  clusterBy(store, 'style')
  const cluster = [...store.nodes.values()].find((node) => node.cluster)
  assert.equal(typeof cluster.created.time, 'number')
  assert.equal(cluster.created.user, 'User')
  assert.deepEqual(cluster.modified, cluster.created)
  store.doc.destroy()
})

test('reaction row is below the label while retaining shape width for hit testing', () => {
  const node = {
    boundingBox: ({ includeLabels }) =>
      includeLabels ? { x1: 0, x2: 90, y2: 60 } : { x1: 20, x2: 70, y2: 40 },
  }
  const box = thumbBounds(node)
  assert.deepEqual(box, { x1: 20, x2: 70, y2: 60 })
  assert.equal(Badges.prototype.isInThumbRow(box, { x: 25, y: 65 }), true)
  assert.equal(Badges.prototype.isInThumbRow(box, { x: 25, y: 45 }), false)
})

test('hidden and analysis-filtered elements fade without exposing collapsed members', () => {
  const store = new MapStore()
  const id = store.addNode({ x: 0, y: 0, hidden: true })
  const cy = cytoscape({ headless: true, styleEnabled: true })
  const unbind = bindGraph(cy, store)
  const node = cy.getElementById(id)
  assert.equal(node.numericStyle('opacity'), 0.2)
  node.removeClass('hidden').addClass('analysisHidden')
  assert.equal(node.numericStyle('opacity'), 0.2)
  node.addClass('clusterHidden')
  assert.equal(node.style('display'), 'none')
  unbind()
  cy.destroy()
  store.doc.destroy()
})

test('factor badges and vote counts fade with the factor and restore their opacity', () => {
  const store = new MapStore()
  const id = store.addNode({
    x: 0,
    y: 0,
    locked: true,
    note: 'note',
    thumbUp: [42],
    thumbDown: [42],
  })
  const cy = cytoscape({ headless: true, styleEnabled: true })
  const unbind = bindGraph(cy, store)
  const node = cy.getElementById(id)
  const stack = []
  const alpha = []
  const ctx = {
    globalAlpha: 1,
    save() {
      stack.push(this.globalAlpha)
    },
    restore() {
      this.globalAlpha = stack.pop()
    },
    fillText() {
      alpha.push(this.globalAlpha)
    },
  }
  const badges = {
    settings: { voting: true },
    clientId: 42,
    icon: (context) => alpha.push(context.globalAlpha),
    drawThumbs: Badges.prototype.drawThumbs,
  }
  for (const [classes, expected] of [
    ['hidden', 0.2],
    ['analysisHidden', 0.2],
    ['', 1],
  ]) {
    node.classes(classes)
    Badges.prototype.drawNodeBadges.call(badges, ctx, node, true)
    assert.deepEqual(alpha.splice(0), Array(6).fill(expected))
    assert.equal(ctx.globalAlpha, 1)
  }
  unbind()
  cy.destroy()
  store.doc.destroy()
})
