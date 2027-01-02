import { test } from 'node:test'
import assert from 'node:assert/strict'
import cytoscape from 'cytoscape'
import { pathsBetween, reachable } from '../../src/app/analysis-graph.js'
import { MapStore } from '../../src/graph/store.js'
import { clusterBy, setCollapsed, dissolveCluster } from '../../src/graph/cluster.js'
import { bindGraph } from '../../src/graph/binding.js'
import { Editor } from '../../src/graph/editing.js'
import { readMapFile, writeMapFile } from '../../src/app/map-file.js'
import { History } from '../../src/app/history.js'
import { writeGraphXml } from '../../src/app/graph-xml.js'
import { writeGml } from '../../src/app/gml.js'
import { writeGraphviz } from '../../src/app/graphviz.js'
import { readSpreadsheet, writeSpreadsheet } from '../../src/app/spreadsheet.js'
import * as Y from 'yjs'

function graph() {
  return cytoscape({
    headless: true,
    elements: [
      ...['a', 'b', 'c', 'd', 'e'].map((id) => ({ data: { id } })),
      ...[
        ['a', 'b'],
        ['b', 'c'],
        ['a', 'c'],
        ['c', 'a'],
        ['d', 'b'],
      ].map(([source, target]) => ({
        data: { id: source + target, source, target },
      })),
    ],
  })
}

function ids(collection) {
  return collection.map((ele) => ele.id()).sort()
}

test('radius respects direction and does not include siblings', () => {
  const cy = graph()
  const root = cy.getElementById('a')
  assert.deepEqual(ids(reachable(cy.elements(), root, 'downstream', 1)), ['a', 'b', 'c'])
  assert.deepEqual(ids(reachable(cy.elements(), root, 'upstream', 1)), ['a', 'c'])
  assert.deepEqual(ids(reachable(cy.elements(), root, 'All', 2)), ['a', 'b', 'c'])
  assert.deepEqual(ids(reachable(cy.elements(), root, 'upstream', 3)), ['a', 'b', 'c', 'd'])
})

test('paths find both directions, handle cycles, and distinguish shortest paths', () => {
  const cy = graph()
  const roots = cy.getElementById('a').union(cy.getElementById('c'))
  const all = pathsBetween(cy.elements(), roots, false)
  const shortest = pathsBetween(cy.elements(), roots, true)
  assert.deepEqual(ids(all.edges()), ['ab', 'ac', 'bc', 'ca'])
  assert.deepEqual(ids(all.nodes()), ['a', 'b', 'c'])
  assert.deepEqual(ids(shortest.edges()), ['ac', 'ca'])
  assert.equal(
    pathsBetween(cy.elements(), cy.getElementById('a').union(cy.getElementById('e')), true).edges()
      .length,
    0
  )
})

test('clearing clusters also clears the shared cluster setting', () => {
  const store = new MapStore()
  store.setSetting('cluster', 'style')
  clusterBy(store, 'none')
  assert.equal(store.meta.get('settings').cluster, 'none')
})

test('cluster mode survives undoing the removal of clusters', () => {
  const store = new MapStore()
  store.nodes.set('a', { style: 'group0', x: 0, y: 0 })
  store.nodes.set('b', { style: 'group0', x: 10, y: 0 })
  clusterBy(store, 'style')
  store.undoManager.stopCapturing()
  clusterBy(store, 'none')
  store.undo()
  const cluster = [...store.nodes.values()].find((node) => node.cluster)
  assert.equal(cluster.cluster.mode, 'style')
})

test('double-click opens the factor editor for clusters but not summary links', () => {
  const opened = []
  const editor = {
    options: {},
    cancelPortal() {},
    elementEditor: { open: (ele) => opened.push(ele) },
  }
  const cluster = { hasClass: () => false, data: () => ({ collapsed: true }) }
  const summary = { hasClass: (name) => name === 'meta' }
  Editor.prototype.onDoubleTap.call(editor, cluster)
  Editor.prototype.onDoubleTap.call(editor, summary)
  assert.deepEqual(opened, [cluster])
  editor.options.isReadOnly = () => true
  Editor.prototype.onDoubleTap.call(editor, cluster)
  assert.deepEqual(opened, [cluster])
})

test('cluster edits and notes survive expand, dissolve, PRSM save and reclustering', () => {
  const store = new MapStore()
  store.nodes.set('a', { style: 'group0', x: 0, y: 0 })
  store.nodes.set('b', { style: 'group0', x: 100, y: 0 })
  clusterBy(store, 'style')
  const [id] = [...store.nodes.entries()].find(([, node]) => node.cluster)
  const note = { ops: [{ insert: 'Cluster note\n' }] }
  store.update('nodes', id, { label: 'Edited cluster', note, value: 42 })
  store.setOverrides('nodes', [id], { shape: 'diamond', 'background-color': '#123456' })
  const edited = store.nodes.get(id)
  setCollapsed(store, id, false)
  setCollapsed(store, id, true)
  assert.deepEqual(store.nodes.get(id), edited)
  clusterBy(store, 'none')
  assert.equal(store.nodes.has(id), false)
  const file = readMapFile(writeMapFile(store)).file
  const restored = new MapStore()
  restored.loadFile(file)
  clusterBy(restored, 'style')
  assert.deepEqual(restored.nodes.get(id), edited)
  assert.equal(restored.nodes.get('a').inCluster, id)
  assert.equal(restored.nodes.get('b').inCluster, id)
  store.doc.destroy()
  restored.doc.destroy()
})

test('archived cluster edits synchronize and undo with clustering', () => {
  const store = new MapStore()
  const peer = new MapStore()
  store.nodes.set('a', { style: 'group0', x: 0, y: 0 })
  store.nodes.set('b', { style: 'group0', x: 10, y: 0 })
  clusterBy(store, 'style')
  const [id] = [...store.nodes.entries()].find(([, node]) => node.cluster)
  store.update('nodes', id, { label: 'Shared cluster', note: 'Shared note' })
  store.undoManager.stopCapturing()
  clusterBy(store, 'none')
  Y.applyUpdate(peer.doc, Y.encodeStateAsUpdate(store.doc))
  clusterBy(peer, 'style')
  assert.equal(peer.nodes.get(id).label, 'Shared cluster')
  assert.equal(peer.nodes.get(id).note, 'Shared note')
  store.undo()
  assert.equal(store.nodes.get(id).label, 'Shared cluster')
  assert.equal(store.clusterArchive.size, 0)
  store.redo()
  assert.equal(store.clusterArchive.get(id).record.note, 'Shared note')
  store.doc.destroy()
  peer.doc.destroy()
})

test('community archives match members rather than reused community numbers', () => {
  const store = new MapStore()
  for (const id of ['a', 'b', 'c', 'd']) store.nodes.set(id, { x: 0, y: 0 })
  const groups = (first, second) =>
    new Map([
      ['0', { label: 'First', members: first }],
      ['1', { label: 'Second', members: second }],
    ])
  clusterBy(store, 'groups', { name: 'louvain', groups: groups(['a', 'b'], ['c', 'd']) })
  store.update('nodes', 'cluster-louvain-0', { label: 'Edited first', note: 'First note' })
  clusterBy(store, 'none')
  clusterBy(store, 'groups', { name: 'louvain', groups: groups(['c', 'd'], ['a', 'b']) })
  assert.equal(store.nodes.get('cluster-louvain-1').label, 'Edited first')
  assert.equal(store.nodes.get('cluster-louvain-1').note, 'First note')
  assert.equal(store.nodes.get('cluster-louvain-0').label, 'Second')
  store.doc.destroy()
})

test('community edits survive reuse of a community number by different members', () => {
  const store = new MapStore()
  for (const id of ['a', 'b', 'c', 'd']) store.nodes.set(id, { x: 0, y: 0 })
  const groups = (members) => new Map([['0', { label: 'Community', members }]])
  clusterBy(store, 'groups', { name: 'louvain', groups: groups(['a', 'b']) })
  store.update('nodes', 'cluster-louvain-0', { label: 'Original', note: 'Original note' })
  clusterBy(store, 'groups', { name: 'louvain', groups: groups(['c', 'd']) })
  store.update('nodes', 'cluster-louvain-0', { label: 'Other' })
  clusterBy(store, 'none')
  clusterBy(store, 'groups', { name: 'louvain', groups: groups(['a', 'b']) })
  assert.equal(store.nodes.get('cluster-louvain-0').label, 'Original')
  assert.equal(store.nodes.get('cluster-louvain-0').note, 'Original note')
  store.doc.destroy()
})

test('active clusters survive PRSM save and replacing a map clears archived clusters', () => {
  const store = new MapStore()
  store.nodes.set('a', { style: 'group0', x: 0, y: 0 })
  store.nodes.set('b', { style: 'group0', x: 10, y: 0 })
  const unclusteredFile = store.toFile()
  clusterBy(store, 'style')
  const id = 'cluster-style-group0'
  store.update('nodes', id, { label: 'Active cluster', note: 'Saved note' })
  const activeFile = readMapFile(writeMapFile(store)).file
  const restored = new MapStore()
  restored.loadFile(activeFile)
  clusterBy(restored, 'none')
  clusterBy(restored, 'style')
  assert.equal(restored.nodes.get(id).label, 'Active cluster')
  assert.equal(restored.nodes.get(id).note, 'Saved note')
  clusterBy(restored, 'none')
  restored.loadFile(unclusteredFile)
  assert.equal(restored.clusterArchive.size, 0)
  store.doc.destroy()
  restored.doc.destroy()
})

test('history snapshots retain dissolved cluster edits for rollback', () => {
  const store = new MapStore()
  store.nodes.set('a', { style: 'group0', x: 0, y: 0 })
  store.nodes.set('b', { style: 'group0', x: 10, y: 0 })
  clusterBy(store, 'style')
  store.update('nodes', 'cluster-style-group0', { label: 'Saved', note: 'Saved note' })
  clusterBy(store, 'none')
  const history = new History({ store, room: 'cluster-test', withUI: false })
  let snapshot
  history.log = (_action, state) => {
    snapshot = state
  }
  clusterBy(store, 'style')
  assert.equal(snapshot.clusterArchive[0].record.note, 'Saved note')
  store.loadFile(snapshot)
  clusterBy(store, 'style')
  assert.equal(store.nodes.get('cluster-style-group0').label, 'Saved')
  assert.equal(store.nodes.get('cluster-style-group0').note, 'Saved note')
  store.doc.destroy()
})

test('non-PRSM graph exports omit active and archived cluster data', () => {
  const store = new MapStore()
  store.nodes.set('a', { label: 'A', style: 'group0', x: 0, y: 0 })
  store.nodes.set('b', { label: 'B', style: 'group0', x: 10, y: 0 })
  clusterBy(store, 'style')
  store.update('nodes', 'cluster-style-group0', { label: 'Private cluster', note: 'Cluster note' })
  for (const mode of ['active', 'archived']) {
    if (mode === 'archived') clusterBy(store, 'none')
    for (const output of [
      writeGraphXml(store, 'graphml'),
      writeGraphXml(store, 'gexf'),
      writeGml(store),
      writeGraphviz(store),
      JSON.stringify(readSpreadsheet(writeSpreadsheet(store)).file),
    ]) {
      assert.doesNotMatch(output, /Private cluster|Cluster note|clusterArchive/)
    }
  }
  store.doc.destroy()
})

for (const mode of ['style', 'color']) {
  test(`expanded ${mode} clusters preserve factors and links through uncluster and recluster`, () => {
    const store = new MapStore()
    store.styles.set('nodeBase', { kind: 'node', css: { 'background-color': '#f00' } })
    store.nodes.set('a', { style: 'group0', x: 0, y: 0 })
    store.nodes.set('b', { style: 'group0', x: 100, y: 0 })
    store.nodes.set('c', { style: 'group1', x: 200, y: 0 })
    store.styles.set('group1', { kind: 'node', css: { 'background-color': '#00f' } })
    store.edges.set('ab', { source: 'a', target: 'b', style: 'edge0' })
    store.edges.set('bc', { source: 'b', target: 'c', style: 'edge0' })
    const cy = cytoscape({ headless: true, styleEnabled: true })
    const unbind = bindGraph(cy, store)
    const clusterId = () =>
      cy
        .nodes()
        .filter((node) => node.data('cluster'))[0]
        .id()
    const check = () => {
      assert.deepEqual(ids(cy.nodes().filter((node) => !node.data('cluster'))), ['a', 'b', 'c'])
      assert.deepEqual(ids(cy.edges().not('.meta')), ['ab', 'bc'])
      assert.equal(cy.getElementById('a').visible(), true)
      assert.equal(cy.getElementById('ab').visible(), true)
      assert.equal(cy.getElementById('bc').visible(), true)
    }
    clusterBy(store, mode)
    setCollapsed(store, clusterId(), false)
    clusterBy(store, 'none')
    check()
    clusterBy(store, mode)
    setCollapsed(store, clusterId(), false)
    check()
    dissolveCluster(store, clusterId())
    check()
    unbind()
    cy.destroy()
    store.doc.destroy()
  })
}
