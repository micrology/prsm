import { test } from 'node:test'
import assert from 'node:assert/strict'
import cytoscape from 'cytoscape'
import { regionElement, regionStyle } from '../../src/graph/region-element.js'

test('drawing mode fades fills without fading borders', () => {
  const rect = {
    id: 'r',
    kind: 'rect',
    x: 10,
    y: 20,
    width: 40,
    height: 30,
    cornerRadius: 10,
    fill: '#ff0000',
    stroke: '#000000',
    strokeWidth: 3,
    zIndex: 2,
  }
  const normal = regionStyle(rect)
  const drawing = regionStyle(rect, true)
  assert.equal(normal['background-opacity'], 1)
  assert.equal(drawing['background-opacity'], 0.7)
  assert.equal(drawing['border-width'], 3)
  assert.equal(drawing.shape, 'round-rectangle')
  assert.equal(regionElement(rect).classes, 'region')
})

test('region descriptions appear as labels in the default font', () => {
  for (const kind of ['rect', 'ellipse', 'collection']) {
    const style = regionStyle({ kind, label: 'Description' })
    assert.equal(style.label, 'Description')
    assert.equal(style['font-family'], 'Oxygen, sans-serif')
    assert.equal(style['font-size'], 14)
    assert.equal(style['text-halign'], 'center')
    assert.equal(style['text-valign'], 'top')
    assert.ok(style['text-margin-y'] < 0)
    assert.ok(regionStyle({ kind, strokeWidth: 20 })['text-margin-y'] < -10)
    assert.equal(regionStyle({ kind }).label, '')
  }
})

test('line SVG represents endpoints, dashed strokes and escaped colours', () => {
  const line = {
    id: 'line',
    kind: 'line',
    x: 20,
    y: 25,
    x1: 10,
    y1: 20,
    x2: 30,
    y2: 30,
    stroke: 'red" onload="bad',
    strokeWidth: 2,
    strokeDashed: true,
  }
  const element = regionElement(line)
  const svg = decodeURIComponent(element.style['background-image'].split(',')[1])
  assert.match(svg, /x1="1" y1="1" x2="21" y2="11"/)
  assert.match(svg, /stroke-dasharray="8 8"/)
  assert.match(svg, /stroke="red&quot; onload=&quot;bad"/)
  assert.deepEqual(element.position, { x: 20, y: 25 })
})

test('Cytoscape accepts the drawing node styles', () => {
  const cy = cytoscape({ headless: true, styleEnabled: true })
  const rect = regionElement(
    {
      id: 'r',
      kind: 'rect',
      x: 0,
      y: 0,
      width: 40,
      height: 30,
      fill: '#ff0000',
      stroke: '#000000',
      strokeWidth: 2,
    },
    true
  )
  const { style, ...definition } = rect
  const node = cy.add(definition)
  node.style(style)
  assert.equal(node.style('shape'), 'rectangle')
  assert.equal(node.style('background-opacity'), '0.7')
  assert.equal(node.style('padding'), '0px')
  assert.equal(node.style('z-compound-depth'), 'top')
  node.style(regionStyle({ kind: 'rect' }))
  assert.equal(node.style('z-compound-depth'), 'bottom')
  cy.destroy()
})
