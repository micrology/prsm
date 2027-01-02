import { test } from 'node:test'
import assert from 'node:assert/strict'
import cytoscape from 'cytoscape'
import { MapStore } from '../../src/graph/store.js'
import { mergeMap } from '../../src/app/merge.js'
import { bindGraph } from '../../src/graph/binding.js'
import { bindRegions } from '../../src/graph/regions-binding.js'

const style = (color) => ({ kind: 'node', name: 'Factor', css: { 'background-color': color } })
const source = () => ({
  meta: { attributeTitles: {} },
  styles: { group0: style('blue') },
  nodes: [
    { id: 'a', label: 'New name', x: 10, y: 20, style: 'group0' },
    { id: 'b', label: 'B', x: 30, y: 40, style: 'group0' },
  ],
  edges: [{ id: 'ab', source: 'a', target: 'b', style: 'edge0' }],
})

test('merge preserves styles, flags renamed factors and links, and is one undo step', () => {
  const store = new MapStore()
  store.nodes.set('a', { label: 'Original', x: 0, y: 0, style: 'group0' })
  store.styles.set('group0', style('red'))
  const result = mergeMap(store, source())
  assert.equal(result.conflicts, 1)
  assert.equal(result.addedNodes, 2)
  assert.equal(result.addedEdges, 1)
  const renamed = [...store.nodes.entries()].find(([, rec]) => rec.label === 'New name')
  assert.equal(renamed[1].overrides['border-color'], '#ff0000')
  assert.equal(store.styles.get(renamed[1].style).css['background-color'], 'blue')
  assert.equal([...store.edges.values()][0].overrides['line-color'], '#ff0000')
  store.undo()
  assert.equal(store.nodes.size, 1)
  assert.equal(store.edges.size, 0)
  assert.equal(store.styles.size, 1)
  store.doc.destroy()
})

test('matching labels reuse factors and preserve links; repeating a merge adds no duplicates', () => {
  const store = new MapStore()
  store.styles.set('group0', style('blue'))
  store.nodes.set('x', { label: 'A B', style: 'group0' })
  const file = source()
  file.nodes[0].label = 'AB'
  assert.equal(mergeMap(store, file).addedEdges, 1)
  assert.equal(store.edges.get('ab').source, 'x')
  const again = mergeMap(store, file)
  assert.equal(again.addedNodes, 0)
  assert.equal(again.addedEdges, 0)
  store.doc.destroy()
})

test('merge warns when a matching factor cannot retain an imported portal destination', () => {
  const store = new MapStore()
  store.styles.set('group0', style('blue'))
  store.nodes.set('a', { label: 'New name', style: 'group0', portal: 'EXISTING' })
  const file = source()
  file.nodes[0].portal = 'IMPORTED'
  file.nodes[1].portal = 'OTHER'
  const result = mergeMap(store, file)
  assert.equal(store.nodes.get('a').portal, 'EXISTING')
  assert.equal(store.nodes.get('b').portal, 'OTHER')
  assert.match(result.warnings.join(' '), /1 portal destination not merged/)
  store.doc.destroy()
})

test('incompatible attributes and ambiguous matching leave the map unchanged', () => {
  const store = new MapStore()
  store.nodes.set('x', { label: 'B' })
  store.nodes.set('y', { label: 'B' })
  assert.throws(() => mergeMap(store, source()), /matches multiple/)
  const file = source()
  file.meta.attributeTitles = { att1: 'Importance' }
  assert.throws(() => mergeMap(store, file), /Attribute att1/)
  assert.equal(store.nodes.size, 2)
  assert.equal(store.edges.size, 0)
  store.doc.destroy()
})

test('merge adds drawings above existing drawings, remaps groups and is undoable', () => {
  const store = new MapStore()
  const cy = cytoscape({ headless: true, styleEnabled: true })
  const unbindGraph = bindGraph(cy, store)
  const binding = bindRegions(cy, store, assert.fail)
  store.nodes.set('decoration', { label: 'Existing factor', x: 0, y: 0 })
  store.regions.set('a', { kind: 'rect', x: 0, y: 0, zIndex: 30 })
  store.regions.set('group', { kind: 'ellipse', x: 0, y: 0, zIndex: -10 })
  const file = source()
  file.regions = [
    { id: 'decoration', kind: 'rect', x: 0, y: 0, fill: '#ff0000', zIndex: -5 },
    { id: 'second', kind: 'ellipse', x: 0, y: 0, zIndex: 9 },
    { id: 'group', kind: 'group', x: 0, y: 0, memberIds: ['decoration', 'second'], zIndex: 9 },
    { id: 'line', kind: 'line', x: 0, y: 0, x1: -10, y1: 0, x2: 10, y2: 0, zIndex: 1 },
    { id: 'text', kind: 'text', x: 0, y: 0, text: 'Background text', zIndex: 1 },
    { id: 'image', kind: 'image', x: 0, y: 0, src: 'data:image/png;base64,AA==', zIndex: 20 },
  ]
  const original = structuredClone(file)
  const result = mergeMap(store, file)
  assert.equal(result.addedRegions, 6)
  assert.deepEqual(result.warnings, [])
  assert.deepEqual(file, original)
  assert.equal(store.nodes.has('a'), false)
  assert.ok([...store.nodes.values()].some((node) => node.label === 'New name'))
  const [groupId, group] = [...store.regions].find(([, rec]) => rec.kind === 'group')
  const [rectId, secondId] = group.memberIds
  assert.notEqual(groupId, 'group')
  assert.notEqual(rectId, 'decoration')
  assert.equal(secondId, 'second')
  assert.equal(store.regions.get(rectId).fill, '#ff0000')
  assert.ok(store.regions.get(rectId).zIndex > 30)
  assert.ok(store.regions.get('line').zIndex > store.regions.get(rectId).zIndex)
  assert.equal(store.regions.get('line').zIndex, store.regions.get('text').zIndex)
  assert.equal(store.regions.get('line').x1, -10)
  assert.equal(store.regions.get('text').text, 'Background text')
  assert.equal(store.regions.get('image').src, 'data:image/png;base64,AA==')
  assert.ok(store.regions.get(secondId).zIndex > store.regions.get(rectId).zIndex)
  assert.ok(store.regions.get('image').zIndex > store.regions.get(secondId).zIndex)
  assert.equal(Number(cy.getElementById(rectId).style('z-index')), store.regions.get(rectId).zIndex)
  assert.equal(Number(cy.getElementById(groupId).style('z-index')), group.zIndex)
  const restored = new MapStore()
  restored.loadFile(store.toFile())
  assert.deepEqual(restored.regions.get(groupId).memberIds, [rectId, secondId])
  restored.doc.destroy()
  store.undo()
  assert.deepEqual([...store.regions.keys()].sort(), ['a', 'group'])
  assert.equal(cy.getElementById(rectId).empty(), true)
  store.redo()
  assert.deepEqual(store.regions.get(groupId).memberIds, [rectId, secondId])
  assert.equal(cy.getElementById(rectId).nonempty(), true)
  binding.destroy()
  unbindGraph()
  cy.destroy()
  store.doc.destroy()
})

test('merge maps Collection members to matched and newly added factors', () => {
  const store = new MapStore()
  const cy = cytoscape({ headless: true, styleEnabled: true })
  const unbindGraph = bindGraph(cy, store)
  const binding = bindRegions(cy, store, assert.fail)
  store.nodes.set('matched', { label: 'New name', x: 100, y: 100, style: 'group0' })
  const file = source()
  file.regions = [{ id: 'collection', kind: 'collection', x: 0, y: 0, memberIds: ['a', 'b'] }]
  mergeMap(store, file)
  assert.deepEqual(store.regions.get('collection').memberIds, ['matched', 'b'])
  assert.equal(cy.getElementById('matched').parent().id(), 'collection')
  assert.equal(cy.getElementById('b').parent().id(), 'collection')
  store.undo()
  assert.equal(cy.getElementById('matched').parent().empty(), true)
  store.redo()
  assert.equal(cy.getElementById('matched').parent().id(), 'collection')
  binding.destroy()
  unbindGraph()
  cy.destroy()
  store.doc.destroy()
})

test('merge rejects conflicting Collections and clustering without changing the map', () => {
  const store = new MapStore()
  store.nodes.set('matched', { label: 'New name', x: 100, y: 100, style: 'group0' })
  const file = source()
  file.regions = [{ id: 'collection', kind: 'collection', x: 0, y: 0, memberIds: ['a', 'b'] }]
  store.regions.set('existing', { kind: 'collection', x: 0, y: 0, memberIds: ['matched'] })
  const before = store.toFile()
  assert.throws(
    () => mergeMap(store, file),
    /factor New name would belong to more than one Collection/
  )
  assert.deepEqual(store.toFile().regions, before.regions)
  assert.deepEqual(store.toFile().nodes, before.nodes)
  assert.deepEqual(store.toFile().edges, before.edges)
  store.regions.delete('existing')
  store.meta.set('settings', { cluster: 'style' })
  assert.throws(() => mergeMap(store, file), /Remove clustering/)
  assert.equal(store.nodes.size, 1)
  assert.equal(store.regions.size, 0)
  store.meta.set('settings', { cluster: 'none' })
  store.nodes.set('cluster', { cluster: { collapsed: true } })
  assert.throws(() => mergeMap(store, file), /Remove clustering/)
  store.nodes.delete('cluster')
  file.nodes[1].label = 'New name'
  assert.throws(() => mergeMap(store, file), /more than one Collection/)
  store.doc.destroy()
})

test('merge reports only legacy background data that was not converted', () => {
  const store = new MapStore()
  const file = source()
  file.meta.legacyBackground = { drawing: {} }
  file.meta.legacyBackgroundConverted = true
  assert.deepEqual(mergeMap(store, file).warnings, [])
  file.meta.legacyBackgroundConverted = false
  file.meta.legacyUnderlay = [{}]
  const warnings = mergeMap(store, file).warnings.join(' ')
  assert.match(warnings, /unconverted legacy background/)
  assert.match(warnings, /unsupported legacy underlay/)
  store.doc.destroy()
})
