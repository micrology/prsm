import { test } from 'node:test'
import assert from 'node:assert/strict'
import cytoscape from 'cytoscape'
import * as Y from 'yjs'
import { MapStore } from '../../src/graph/store.js'
import { bindGraph } from '../../src/graph/binding.js'
import { readMapFile, writeMapFile } from '../../src/app/map-file.js'
import { createDefaultMap } from '../../src/graph/defaults.js'
import { linkColumns } from '../../src/graph/columns.js'
import { legacyToV2, normaliseLegacy } from '../../src/graph/legacy.js'

test('native defaults preserve the original new-map appearance and are independent', () => {
  const first = createDefaultMap()
  const second = createDefaultMap()
  assert.deepEqual(first, legacyToV2(normaliseLegacy({ nodes: [], edges: [] })).file)
  first.styles.group0.css.shape = 'changed'
  assert.notEqual(first.styles.group0.css.shape, second.styles.group0.css.shape)
})

const sample = () => ({
  format: 'prsm',
  schemaVersion: 2,
  meta: {
    title: 'Example',
    settings: { curve: 'Straight' },
    legacyBackground: { drawing: { type: 'rect', width: 10, height: 20 } },
  },
  styles: { group0: { kind: 'node', name: 'Factor', css: {} } },
  nodes: [
    { id: 'a', label: 'First', x: 10, y: 20, style: 'group0', note: { ops: [{ insert: 'Hi' }] } },
    { id: 'b', label: 'Second', x: 30, y: 40, style: 'group0' },
  ],
  edges: [{ id: 'ab', source: 'a', target: 'b', label: 'Link' }],
  history: [{ time: 123, user: 'Tester', action: 'made a map' }],
})

test('application version is recorded separately from the compatible schema version', () => {
  const old = new MapStore()
  old.loadFile(sample())
  const store = new MapStore(undefined, '4.0.1')
  Y.applyUpdate(store.doc, Y.encodeStateAsUpdate(old.doc))
  assert.equal(store.meta.get('version'), undefined)
  store.updateAppVersion()
  assert.equal(store.meta.get('version'), '4.0.1')
  assert.equal(store.meta.get('schemaVersion'), 2)
  const saved = readMapFile(writeMapFile(store)).file
  assert.equal(saved.meta.version, '4.0.1')
  assert.equal(saved.schemaVersion, 2)
  store.loadFile(sample())
  assert.equal(store.meta.get('version'), '4.0.1')
  old.doc.destroy()
  store.doc.destroy()
})

test('read-only maps are not stamped, but saved copies record the current version', () => {
  const old = new MapStore()
  const file = sample()
  file.meta.viewOnly = true
  file.meta.version = '4.0.0'
  old.loadFile(file)
  const store = new MapStore(undefined, '4.0.1')
  Y.applyUpdate(store.doc, Y.encodeStateAsUpdate(old.doc))
  store.updateAppVersion()
  assert.equal(store.meta.get('version'), '4.0.0')
  assert.equal(readMapFile(writeMapFile(store)).file.meta.version, '4.0.1')
  assert.equal(store.meta.get('version'), '4.0.0')
  old.doc.destroy()
  store.doc.destroy()
})

test('native map and history survive a round trip and its legacy background is converted once', () => {
  const source = new MapStore()
  source.loadFile(sample(), { replaceHistory: true })
  const { file, warnings } = readMapFile(writeMapFile(source))
  assert.deepEqual(warnings, [])
  assert.deepEqual(file.nodes, sample().nodes)
  assert.deepEqual(file.edges, sample().edges)
  assert.deepEqual(file.history, sample().history)
  assert.deepEqual(file.meta.legacyBackground, sample().meta.legacyBackground)
  assert.equal(file.regions[0].kind, 'rect')
  assert.equal(file.meta.legacyBackgroundConverted, true)
  const restored = new MapStore()
  restored.loadFile(file, { replaceHistory: true })
  assert.deepEqual(restored.history.toArray(), sample().history)
  source.doc.destroy()
  restored.doc.destroy()
})

test('legacy files are converted and retain original backgrounds and history', () => {
  const legacy = {
    mapTitle: 'Old map',
    nodes: [{ id: 1, label: 'A', x: 10, y: 20 }],
    edges: [],
    background: { objects: [{ type: 'rect', width: 10, height: 10 }, { type: 'path' }] },
    underlay: [{ x: 1, y: 2 }],
    history: [{ time: 12, user: 'Tester', action: 'created a map' }],
  }
  const { file, warnings } = readMapFile(` \n${JSON.stringify(legacy)}`)
  assert.equal(file.meta.title, 'Old map')
  assert.deepEqual(file.meta.legacyBackground, legacy.background)
  assert.deepEqual(file.meta.legacyUnderlay, legacy.underlay)
  assert.deepEqual(file.history, legacy.history)
  assert.equal(file.regions[0].kind, 'rect')
  assert.match(warnings.join(' '), /Ignored 1 freehand/)
  assert.match(warnings.join(' '), /underlay.*not supported/)
})

test('legacy files warn when missing styles require base-style fallbacks', () => {
  const legacy = {
    nodes: [{ id: 'a', grp: 'missing-node' }, { id: 'b' }],
    edges: [{ id: 'ab', from: 'a', to: 'b', grp: 'missing-edge' }],
  }
  const { file, warnings } = readMapFile(JSON.stringify(legacy))
  assert.equal(file.nodes[0].style, 'nodeBase')
  assert.equal(file.edges[0].style, 'edgeBase')
  assert.match(
    warnings.join('; '),
    /Unknown styles were replaced with base styles \(affected elements: 2\)/
  )
})

test('legacy files warn when link curves fall back to the map-wide curve', () => {
  const legacy = {
    nodes: [{ id: 'a' }, { id: 'b' }],
    edges: [
      { id: 'ab', from: 'a', to: 'b', smooth: { type: 'curvedCW', roundness: 0.2 } },
      { id: 'ba', from: 'b', to: 'a', smooth: { type: 'curvedSymmetricCW', roundness: 0.3 } },
      { id: 'default', from: 'a', to: 'b', smooth: { type: 'cubicBezier', roundness: 0.5 } },
      { id: 'missing', from: 'a', to: 'missing', smooth: { type: 'curvedCW' } },
    ],
  }
  const { file, warnings } = readMapFile(JSON.stringify(legacy))
  assert.equal(file.edges[0].curve, undefined)
  assert.deepEqual(file.edges[1].curve, { side: 1, roundness: 0.3 })
  assert.match(warnings.join('; '), /legacy link curves may look different \(affected links: 1\)/)
})

test('legacy cubic curves only warn when they differ from the map-wide default', () => {
  const legacy = {
    nodes: [{ id: 'a' }, { id: 'b' }],
    edges: [
      { id: 'default', from: 'a', to: 'b', smooth: { type: 'cubicBezier', roundness: 0 } },
      { id: 'curved', from: 'a', to: 'b', smooth: { type: 'cubicBezier', roundness: 0.5 } },
      {
        id: 'forced',
        from: 'a',
        to: 'b',
        smooth: { type: 'cubicBezier', roundness: 0, forceDirection: 'horizontal' },
      },
    ],
    buttons: { curve: 'Straight' },
  }
  const { warnings } = readMapFile(JSON.stringify(legacy))
  assert.match(warnings.join('; '), /legacy link curves may look different \(affected links: 2\)/)
  legacy.edges = [legacy.edges[0]]
  assert.deepEqual(readMapFile(JSON.stringify(legacy)).warnings, [])
})

test('conflicting legacy link IDs are uniquely remapped and reported per link', () => {
  const legacy = {
    nodes: [{ id: 'a' }, { id: 'a-e' }, { id: 'b' }],
    edges: [
      { id: 'a', from: 'a', to: 'b', label: 'first' },
      { id: 'a-e-e', from: 'a-e', to: 'b', label: 'second' },
    ],
  }
  const { file, warnings } = readMapFile(JSON.stringify(legacy))
  assert.deepEqual(
    file.edges.map(({ id }) => id),
    ['a-e-e', 'a-e-e-e']
  )
  assert.deepEqual(
    file.edges.map(({ source, target }) => [source, target]),
    [
      ['a', 'b'],
      ['a-e', 'b'],
    ]
  )
  assert.match(
    warnings.join('; '),
    /Link IDs were changed to avoid conflicts \(affected links: 2\)/
  )
})

test('legacy link attributes survive import, table access and native file round trip', () => {
  const legacy = {
    nodes: [{ id: 'a' }, { id: 'b' }],
    edges: [{ id: 'ab', from: 'a', to: 'b', att1: 'strong', att2: 0, att3: false }],
    attributeTitles: { att1: 'Strength', att2: 'Count', att3: 'Enabled' },
  }
  const { file } = readMapFile(JSON.stringify(legacy))
  const store = new MapStore()
  store.loadFile(file)
  const columns = linkColumns(store)
  assert.equal(
    columns.find((column) => column.id === 'att1').get({ rec: store.edges.get('ab') }),
    'strong'
  )
  const roundTrip = readMapFile(writeMapFile(store)).file
  assert.deepEqual(
    [roundTrip.edges[0].att1, roundTrip.edges[0].att2, roundTrip.edges[0].att3],
    ['strong', 0, false]
  )
  assert.deepEqual(roundTrip.meta.attributeTitles, legacy.attributeTitles)
  store.doc.destroy()
})

test('legacy portals survive conversion and a native file round trip', () => {
  const legacy = {
    nodes: [{ id: 'a', label: 'Portal', shape: 'image', portal: 'CUSTOM-123' }],
    edges: [],
  }
  const { file } = readMapFile(JSON.stringify(legacy))
  const store = new MapStore()
  store.loadFile(file)
  assert.equal(readMapFile(writeMapFile(store)).file.nodes[0].portal, 'CUSTOM-123')
  store.doc.destroy()
})

test('deleted converted drawings are not recreated from the retained background', () => {
  const { file } = readMapFile(JSON.stringify(sample()))
  file.regions = []
  const reopened = readMapFile(JSON.stringify(file))
  assert.deepEqual(reopened.file.regions, [])
  assert.deepEqual(reopened.file.meta.legacyBackground, sample().meta.legacyBackground)
})

test('legacy drawing IDs are remapped if they collide with graph IDs', () => {
  const file = sample()
  file.meta.legacyBackground = { a: { type: 'rect', width: 10, height: 20 } }
  const result = readMapFile(JSON.stringify(file))
  assert.notEqual(result.file.regions[0].id, 'a')
  assert.equal(result.file.nodes[0].id, 'a')
})

test('replacing a link with a factor of the same ID keeps the new factor visible', () => {
  const store = new MapStore()
  const cy = cytoscape({ headless: true, styleEnabled: true })
  const unbind = bindGraph(cy, store)
  store.loadFile(sample())
  const next = sample()
  next.edges = []
  next.nodes.push({ id: 'ab', label: 'New factor', style: 'group0' })
  store.loadFile(next)
  assert.equal(cy.getElementById('ab').isNode(), true)
  unbind()
  cy.destroy()
  store.doc.destroy()
})

test('invalid files and unsupported schemas are rejected before replacing a map', () => {
  for (const input of [
    '{}',
    'not a map',
    JSON.stringify({ ...sample(), schemaVersion: 3 }),
    JSON.stringify({ ...sample(), edges: [{ id: 'bad', source: 'a', target: 'missing' }] }),
    JSON.stringify({ ...sample(), edges: [{ id: 'a', source: 'a', target: 'b' }] }),
    JSON.stringify({ ...sample(), styles: { broken: null } }),
    JSON.stringify({ ...sample(), history: [null] }),
    JSON.stringify({ ...sample(), clusterArchive: [{ id: 'broken', record: null }] }),
    JSON.stringify({ ...sample(), nodes: [{ id: 'bad', portal: {} }], edges: [] }),
  ]) {
    assert.throws(() => readMapFile(input))
  }
})

test('replacing a map clears old metadata and updates an existing edge endpoint', () => {
  const store = new MapStore()
  const cy = cytoscape({ headless: true, styleEnabled: true })
  const unbind = bindGraph(cy, store)
  store.loadFile(sample(), { replaceHistory: true })
  const next = sample()
  next.meta = { title: 'New map' }
  next.nodes.push({ id: 'c', label: 'Third', style: 'group0' })
  next.edges[0].target = 'c'
  next.history = []
  store.loadFile(next, { replaceHistory: true })
  assert.equal(store.meta.has('legacyBackground'), false)
  assert.equal(cy.getElementById('ab').target().id(), 'c')
  assert.equal(store.history.length, 0)
  unbind()
  cy.destroy()
  store.doc.destroy()
})
