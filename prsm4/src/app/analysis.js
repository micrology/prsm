/*********************************************************************************************

PRSM Participatory System Mapper

Copyright (c) [2022] Nigel Gilbert email: prsm@prsm.uk
This software is licenced under the PolyForm Noncommercial License 1.0.0
<https://polyformproject.org/licenses/noncommercial/1.0.0>
See the file LICENSE.md for details.

Provides map analysis and clustering controls.
********************************************************************************************/

import { clusterBy, clusterByLouvain } from '../graph/cluster.js'
import { applyCurves } from '../graph/graph.js'
import { hasCollections } from '../graph/regions-model.js'
import { computeStats } from '../graph/stats.js'
import { alertMsg, elem, listen, statusMsg } from '../shared/utils.js'
import { PathSearchLimitError, pathsBetween, reachable } from './analysis-graph.js'
import { shortLabel } from './selection-status.js'

const METRICS = {
  Inputs: 'inDegree',
  Outputs: 'outDegree',
  Leverage: 'leverage',
  Centrality: 'betweenness',
}
const MODES = ['radius', 'stream', 'paths']

/**
 * Join analysis roots into a readable list.
 * @param {cytoscape.NodeCollection} roots Selected factors.
 * @returns {string} Factor names.
 */
function rootNames(roots) {
  const names = roots.map((node) => shortLabel(node.data('label')) || node.id())
  if (names.length < 2) return names[0] ?? ''
  return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
}

/**
 * Describe the active analysis filters for the status bar.
 * @param {object} values Active filter values.
 * @param {cytoscape.NodeCollection} roots Selected factors.
 * @returns {string} Human-readable analysis status.
 */
export function analysisStatus(values, roots) {
  const names = rootNames(roots)
  const messages = []
  if (values.radius !== 'All') {
    const distance = Number(values.radius)
    messages.push(
      `Showing factors ${distance} ${distance === 1 ? 'link' : 'links'} away from ${names}`
    )
  }
  if (values.stream !== 'All') {
    messages.push(`showing factors ${values.stream} from ${names}`)
  }
  if (values.paths !== 'All') {
    messages.push(
      `${values.paths === 'shortestPath' ? 'showing shortest path' : 'showing all paths'} between ${names}`
    )
  }
  return messages
    .map((message, index) => (index ? message : message[0].toUpperCase() + message.slice(1)))
    .join('; ')
}

/**
 * Read a factor's unscaled dimension, including sizes generated from labels.
 * @param {cytoscape.NodeSingular} node Factor.
 * @param {'width'|'height'} dimension Dimension to measure.
 * @returns {number} Resolved dimension, or zero while the node is not measurable.
 */
function originalDimension(node, dimension) {
  const measured = node[dimension]()
  if (Number.isFinite(measured)) return measured
  const styled = node.numericStyle(dimension)
  return Number.isFinite(styled) ? styled : 0
}

/** Analysis filters are local; sizing and clusters are shared map settings. */
export class Analysis {
  /**
   * Connect analysis controls to the shared map and displayed graph.
   * @param {object} options Analysis dependencies.
   * @param {import('../graph/store.js').MapStore} options.store Shared map.
   * @param {cytoscape.Core} options.cy Displayed graph.
   */
  constructor({ store, cy }) {
    this.store = store
    this.cy = cy
    this.roots = []
    this.selectionPending = false
    this.showingStatus = false
    for (const mode of MODES) {
      for (const radio of document.querySelectorAll(`input[name="${mode}"]`)) {
        radio.addEventListener('change', () => this.choose())
      }
    }
    cy.on('select unselect', 'node', () => this.onSelectionChange())
    listen('sizing', 'change', (e) => store.setSetting('sizing', e.target.value))
    listen('clustering', 'change', (e) => this.cluster(e.target.value))
    store.doc.on('afterTransaction', (tr) => this.onChange(tr))
    this.update()
  }

  /**
   * Read the selected analysis filters.
   * @returns {object} Selected radius, stream and paths values.
   */
  values() {
    return Object.fromEntries(
      MODES.map((name) => [name, document.querySelector(`input[name="${name}"]:checked`).value])
    )
  }

  /**
   * Use the current selection as the roots of the chosen filters.
   * @returns {void}
   */
  choose() {
    const values = this.values()
    if (Object.values(values).every((v) => v === 'All')) {
      this.roots = []
      return this.filter()
    }
    const nodes = this.cy
      .nodes(':selected')
      .not('.region')
      .filter((n) => !n.data('cluster'))
    const minimum = values.paths === 'All' ? 1 : 2
    if (nodes.length < minimum) {
      alertMsg(
        minimum === 2
          ? 'Select at least 2 factors to show paths between them'
          : 'A factor needs to be selected',
        'warn'
      )
      for (const name of MODES) {
        document.querySelector(`input[name="${name}"][value="All"]`).checked = true
      }
      this.roots = []
      return this.filter()
    }
    this.roots = nodes.map((n) => n.id())
    this.filter()
  }

  /**
   * Reapply active filters after the selected factors change.
   * @returns {void}
   */
  onSelectionChange() {
    if (this.selectionPending) return
    if (Object.values(this.values()).every((value) => value === 'All')) return
    this.selectionPending = true
    queueMicrotask(() => {
      this.selectionPending = false
      this.choose()
    })
  }

  /**
   * Update the status bar with the active analysis description.
   * @param {cytoscape.NodeCollection} roots Visible selected factors.
   * @returns {void}
   */
  showStatus(roots) {
    const message = analysisStatus(this.values(), roots)
    if (message) {
      statusMsg(message)
      this.showingStatus = true
    } else if (this.showingStatus) {
      statusMsg('')
      this.showingStatus = false
    }
  }

  /**
   * Show only graph elements matching the local analysis filters.
   * @returns {void}
   */
  filter() {
    const { cy } = this
    const { radius, stream, paths } = this.values()
    const candidates = cy.elements().not('.meta, .hidden, .clusterHidden, .region')
    const availableNodes = candidates.nodes()
    const availableEdges = candidates
      .edges()
      .filter(
        (edge) => availableNodes.contains(edge.source()) && availableNodes.contains(edge.target())
      )
    const graph = availableNodes.union(availableEdges)
    const roots = cy.collection(this.roots.map((id) => cy.getElementById(id))).intersection(graph)
    if (this.roots.length && roots.empty()) {
      for (const name of MODES) {
        document.querySelector(`input[name="${name}"][value="All"]`).checked = true
      }
      this.roots = []
      statusMsg('Analysis cleared: the selected factors are no longer visible')
    }
    let nodes = graph.nodes()
    let edges = graph.edges()
    if (this.roots.length && roots.nonempty()) {
      const distance = radius === 'All' ? Infinity : Number(radius)
      nodes = reachable(graph, roots, stream, distance)
      edges = edges.filter((e) => nodes.contains(e.source()) && nodes.contains(e.target()))
      if (paths !== 'All') {
        try {
          const result = pathsBetween(nodes.union(edges), roots, paths === 'shortestPath')
          if (result.edges().empty()) {
            alertMsg('No path between the selected factors', 'warn')
            elem('pathsAll').checked = true
          } else {
            nodes = result.nodes()
            edges = result.edges()
          }
        } catch (error) {
          if (!(error instanceof PathSearchLimitError)) throw error
          alertMsg(error.message, 'warn')
          elem('pathsAll').checked = true
        }
      }
    }
    cy.batch(() => {
      cy.elements().removeClass('analysisHidden')
      candidates.edges().difference(availableEdges).addClass('analysisHidden')
      if (this.roots.length && roots.nonempty()) {
        graph.difference(nodes.union(edges)).addClass('analysisHidden')
      }
    })
    this.showStatus(roots)
  }

  /**
   * Group factors using the selected clustering method.
   * @param {string} mode Clustering method or attribute key.
   * @returns {void}
   */
  cluster(mode) {
    if (mode !== 'none' && hasCollections(this.store.regions, this.store.nodes)) {
      alertMsg('Delete Collections before clustering factors', 'error')
      this.showSettings()
      return
    }
    const count = mode === 'louvain' ? clusterByLouvain(this.store) : clusterBy(this.store, mode)
    if (count < 0) {
      alertMsg('There are no links to analyse', 'warn')
      this.showSettings()
      return
    }
    statusMsg(mode === 'none' ? 'Clustering removed' : `${count} clusters created`)
  }

  /**
   * Refresh analysis when a relevant shared map collection changes.
   * @param {import('yjs').Transaction} tr Completed transaction.
   * @returns {void}
   */
  onChange(tr) {
    if (
      tr.changed.has(this.store.nodes) ||
      tr.changed.has(this.store.edges) ||
      tr.changed.has(this.store.styles) ||
      tr.changed.has(this.store.meta)
    ) {
      this.update()
    }
  }

  /**
   * Refresh settings, factor sizes and the analysis filter.
   * @returns {void}
   */
  update() {
    this.showSettings()
    this.size()
    this.filter()
  }

  /**
   * Reflect shared sizing and clustering settings in the controls.
   * @returns {void}
   */
  showSettings() {
    const settings = this.store.meta.get('settings') ?? {}
    elem('sizing').value = settings.sizing ?? 'Off'
    const menu = elem('clustering')
    const cluster = [...this.store.nodes.values()].find((node) => node.cluster)?.cluster
    const mode = cluster ? (cluster.mode ?? settings.cluster ?? 'none') : 'none'
    for (const option of [...menu.options]) {
      if (!['none', 'style', 'color', 'louvain'].includes(option.value)) option.remove()
    }
    for (const [key, title] of Object.entries(this.store.attributeTitles())) {
      if (title !== '*deleted*') menu.add(new Option(title, key))
    }
    menu.value = mode
    if (menu.selectedIndex < 0) menu.value = 'none'
  }

  /**
   * Size displayed factors according to the selected network measure.
   * @returns {void}
   */
  size() {
    const mode = this.store.meta.get('settings')?.sizing ?? 'Off'
    const nodes = this.cy
      .nodes()
      .not('.region')
      .filter((n) => !n.data('cluster'))
    const stats = METRICS[mode]
      ? computeStats(this.store, { centrality: mode === 'Centrality' })
      : null
    const values = nodes.map((n) => stats?.get(n.id())?.[METRICS[mode]] ?? 0)
    const min = Math.min(...values)
    const max = Math.max(...values)
    this.cy.batch(() => {
      for (const node of nodes) {
        node.removeStyle('width height')
        const overrides = node.scratch('_ov')
        if (overrides?.width !== undefined) node.style('width', overrides.width)
        if (overrides?.height !== undefined) node.style('height', overrides.height)
      }
      const originalSizes = nodes.map((node) => ({
        width: originalDimension(node, 'width'),
        height: originalDimension(node, 'height'),
      }))
      const equalWidth = Math.max(0, ...originalSizes.map(({ width }) => width))
      const equalHeight = Math.max(0, ...originalSizes.map(({ height }) => height))
      nodes.forEach((node, i) => {
        if (mode === 'Off') {
          return
        }
        if (mode === 'Equal') {
          return node.style({ width: equalWidth, height: equalHeight })
        }
        const factor = 1 + (max === min ? 0 : (values[i] - min) / (max - min))
        if (Number.isFinite(factor)) {
          node.style({
            width: originalSizes[i].width * factor,
            height: originalSizes[i].height * factor,
          })
        }
      })
    })
    applyCurves(this.cy, this.cy.scratch('curveMode'))
  }
}
