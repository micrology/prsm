/*********************************************************************************************

PRSM Participatory System Mapper

Copyright (c) [2022] Nigel Gilbert email: prsm@prsm.uk
This software is licenced under the PolyForm Noncommercial License 1.0.0
<https://polyformproject.org/licenses/noncommercial/1.0.0>
See the file LICENSE.md for details.

Arranges factors using the available map layouts.
********************************************************************************************/

import cytoscape from 'cytoscape'
import fcose from 'cytoscape-fcose'
import dagre from 'cytoscape-dagre'
import { trophicPositions } from '../graph/trophic.js'

cytoscape.use(fcose)
cytoscape.use(dagre)

const VERTICAL_GAP = 10
const FORCE_GAP = 10
const FORCE_SEPARATION_PASSES = 100

export const LAYOUTS = {
  off: 'Off',
  trophic: 'Trophic',
  fan: 'Fan',
  force: 'Force-directed',
  hierarchical: 'Hierarchical',
}

/**
 * Find factors visible to a layout.
 * @param {cytoscape.Core} cy
 * @returns {cytoscape.NodeCollection} the factors that are on show (not hidden, not inside a closed cluster)
 */
function visibleFactors(cy) {
  return cy.nodes().not('.hidden, .clusterHidden, .region, :parent')
}

/**
 * Collect the current positions of factors.
 * @param {cytoscape.NodeCollection} nodes
 * @returns {Object<string,{x:number,y:number}>} their present positions
 */
function positionsOf(nodes) {
  const positions = {}
  nodes.forEach((n) => (positions[n.id()] = { ...n.position() }))
  return positions
}

/**
 * Gently separate overlapping factor bounds after the force layout settles.
 * @param {cytoscape.NodeCollection} nodes Factors to separate.
 * @param {Object<string,{x:number,y:number}>} positions Positions to adjust.
 * @returns {void}
 */
function separateFactors(nodes, positions) {
  const bounds = nodes.map((node) => {
    const position = node.position()
    const box = node.boundingBox({ includeLabels: true, includeOverlays: false })
    return {
      position: positions[node.id()],
      left: box.x1 - position.x,
      right: box.x2 - position.x,
      top: box.y1 - position.y,
      bottom: box.y2 - position.y,
    }
  })
  for (let pass = 0; pass < FORCE_SEPARATION_PASSES; pass++) {
    let moved = false
    for (let i = 0; i < bounds.length; i++) {
      for (let j = i + 1; j < bounds.length; j++) {
        moved = separatePair(bounds[i], bounds[j]) || moved
      }
    }
    if (!moved) break
  }
}

/**
 * Move two overlapping factor bounds apart along their shorter overlap.
 * @param {object} a First factor and bounds offsets.
 * @param {object} b Second factor and bounds offsets.
 * @returns {boolean} Whether the factors moved.
 */
function separatePair(a, b) {
  const first = a.position
  const second = b.position
  const dx = second.x - first.x + (b.left + b.right - a.left - a.right) / 2
  const dy = second.y - first.y + (b.top + b.bottom - a.top - a.bottom) / 2
  const overlapX = (a.right - a.left + b.right - b.left) / 2 + FORCE_GAP - Math.abs(dx)
  const overlapY = (a.bottom - a.top + b.bottom - b.top) / 2 + FORCE_GAP - Math.abs(dy)
  if (overlapX <= 0.01 || overlapY <= 0.01) return false
  const axis = overlapX < overlapY ? 'x' : 'y'
  const direction = Math.sign(axis === 'x' ? dx : dy) || 1
  const distance = ((axis === 'x' ? overlapX : overlapY) / 2) * direction
  first[axis] -= distance
  second[axis] += distance
  return true
}

/**
 * Trophic layout: causes to the left, effects to the right
 * @param {cytoscape.Core} cy
 * @returns {Object<string,{x:number,y:number}>} new positions
 */
function trophicLayout(cy) {
  const nodes = visibleFactors(cy)
  const links = nodes.edgesWith(nodes).map((e) => ({ from: e.source().id(), to: e.target().id() }))
  const records = nodes.map((n) => ({ id: n.id(), ...n.position() }))
  return trophicPositions(records, links, (id) => cy.getElementById(id).outerHeight())
}

/**
 * Factors reachable from the selected ones by following links one way, in rows by distance
 * @param {cytoscape.Core} cy
 * @param {string} direction 'to' (follow links forwards) or 'from' (backwards)
 * @returns {Map<string, number>} the level (links away from the selection) of each factor
 */
function fanLevels(cy, direction) {
  const shown = visibleFactors(cy)
  const levels = new Map()
  let frontier = cy.nodes(':selected').intersection(shown)
  frontier.forEach((n) => levels.set(n.id(), 0))
  for (let level = 1; frontier.nonempty(); level++) {
    const reached = direction === 'to' ? frontier.outgoers('node') : frontier.incomers('node')
    frontier = reached.intersection(shown).filter((n) => !levels.has(n.id()))
    frontier.forEach((n) => levels.set(n.id(), level))
  }
  return levels
}

/**
 * Fan layout: the selected factors in one column, and the factors they lead to (or come from)
 * in columns further and further away
 * @param {cytoscape.Core} cy
 * @returns {Object<string,{x:number,y:number}>} new positions
 */
function fanLayout(cy) {
  const selected = visibleFactors(cy).filter(':selected')
  if (selected.empty()) {
    throw new Error('A factor must be selected before applying the Fan layout')
  }
  const direction =
    selected.outgoers('node').length > selected.incomers('node').length ? 'to' : 'from'
  const levels = fanLevels(cy, direction)
  const nodes = visibleFactors(cy)
  const minX = Math.min(...nodes.map((n) => n.position('x')))
  const maxX = Math.max(...nodes.map((n) => n.position('x')))
  const last = Math.max(...levels.values(), 1)
  const positions = {}
  for (let l = 0; l <= last; l++) {
    const x =
      direction === 'to' ? minX + (l * (maxX - minX)) / last : maxX - (l * (maxX - minX)) / last
    const row = nodes
      .filter((n) => (levels.get(n.id()) ?? 0) === l)
      .sort((a, b) => a.position('y') - b.position('y'))
    const heights = row.map((n) => n.outerHeight() + VERTICAL_GAP)
    let y = -heights.reduce((a, b) => a + b, 0) / 2
    row.forEach((n, i) => {
      positions[n.id()] = { x, y }
      y += heights[i]
    })
  }
  return positions
}

/**
 * Run one of the Cytoscape layout extensions on the visible factors
 * @param {cytoscape.Core} cy
 * @param {object} options layout options
 * @param {boolean} [separate] Whether to separate overlapping factors.
 * @returns {Promise<Object<string,{x:number,y:number}>>} the positions it chose
 */
function runExtension(cy, options, separate = false) {
  const nodes = visibleFactors(cy)
  const before = positionsOf(nodes)
  const layout = nodes
    .union(nodes.edgesWith(nodes))
    .layout({ animate: false, fit: false, ...options })
  return new Promise((resolve) => {
    layout.one('layoutstop', () => {
      const after = positionsOf(nodes)
      if (separate) separateFactors(nodes, after)
      nodes.forEach((n) => n.position(before[n.id()]))
      resolve(after)
    })
    layout.run()
  })
}

/**
 * Compute the positions that a layout would give the factors of the map
 * @param {string} name a key of LAYOUTS
 * @param {cytoscape.Core} cy
 * @returns {Promise<Object<string,{x:number,y:number}>>} new positions, by factor id
 */
export async function layoutPositions(name, cy) {
  switch (name) {
    case 'trophic':
      return trophicLayout(cy)
    case 'fan':
      return fanLayout(cy)
    case 'force':
      return runExtension(
        cy,
        {
          name: 'fcose',
          randomize: false,
          quality: 'proof',
          nodeDimensionsIncludeLabels: true,
          nodeRepulsion: () => 60000,
          idealEdgeLength: () => 250,
          gravity: 0.1,
          tilingPaddingVertical: FORCE_GAP,
          tilingPaddingHorizontal: FORCE_GAP,
        },
        true
      )
    case 'hierarchical':
      return runExtension(cy, { name: 'dagre', rankDir: 'LR', nodeSep: 30, rankSep: 80 })
    default:
      return {}
  }
}
