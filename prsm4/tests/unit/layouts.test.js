import { test } from 'node:test'
import assert from 'node:assert/strict'
import cytoscape from 'cytoscape'
import { layoutPositions } from '../../src/app/layouts.js'

test('force layout separates differently sized factors without moving the graph', async () => {
  const cy = cytoscape({
    headless: true,
    styleEnabled: true,
    style: [{ selector: 'node', style: { width: 'data(width)', height: 'data(height)' } }],
    elements: [
      ...Array.from({ length: 18 }, (_, i) => ({
        data: { id: `n${i}`, width: i % 2 ? 200 : 80, height: i % 3 ? 60 : 100 },
        position: { x: (i % 3) * 10, y: Math.floor(i / 3) * 10 },
      })),
      ...Array.from({ length: 17 }, (_, i) => ({
        data: { id: `e${i}`, source: `n${i}`, target: `n${i + 1}` },
      })),
      { data: { id: 'hidden', width: 80, height: 60 }, classes: 'hidden' },
      { data: { id: 'region', width: 80, height: 60 }, classes: 'region' },
    ],
  })
  const nodes = cy.nodes().not('.hidden, .region')
  const before = nodes.map((node) => ({ ...node.position() }))
  const positions = await layoutPositions('force', cy)
  assert.equal(positions.hidden, undefined)
  assert.equal(positions.region, undefined)
  nodes.forEach((node, i) => assert.deepEqual(node.position(), before[i]))
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const a = nodes[i]
      const b = nodes[j]
      const dx = Math.abs(positions[a.id()].x - positions[b.id()].x)
      const dy = Math.abs(positions[a.id()].y - positions[b.id()].y)
      assert.ok(
        dx >= (a.outerWidth() + b.outerWidth()) / 2 ||
          dy >= (a.outerHeight() + b.outerHeight()) / 2,
        `${a.id()} overlaps ${b.id()}`
      )
    }
  }
  cy.destroy()
})
