/*********************************************************************************************

PRSM Participatory System Mapper

Copyright (c) [2022] Nigel Gilbert email: prsm@prsm.uk
This software is licenced under the PolyForm Noncommercial License 1.0.0
<https://polyformproject.org/licenses/noncommercial/1.0.0>
See the file LICENSE.md for details.

Keeps the displayed graph in sync with the map.
********************************************************************************************/

/* ****************************************************************************************
binding.js: keep a Cytoscape graph in step with a MapStore (one-way: store -> graph).
User gestures never change the graph directly; they call MapStore methods, whose changes come
back through here, whether they are local, undone, or made by another user.
**************************************************************************************** */
import { compileStylesheet, nodeElement, edgeElement, applyCurves } from './graph.js'
import { applyClusterView, VIEW_CLASSES } from './clusterview.js'

const POSITION_EPSILON = 0.01

/**
 * Identify the cluster state relevant to rendering a factor.
 * @param {object} data node data (or record)
 * @returns {string} a value that changes when the node's cluster membership changes
 */
function clusterKey(data) {
  return JSON.stringify([data.cluster, data.inCluster])
}

/**
 * Add an element, applying its style overrides afterwards (Cytoscape warns about a style given at creation)
 * @param {cytoscape.Core} cy
 * @param {object} def element definition
 * @returns {cytoscape.CollectionReturnValue}
 */
function addElement(cy, def) {
  const { style, ...rest } = def
  const added = cy.add(rest)
  if (style) added.style(style)
  return added
}

/**
 * Bring one node in the graph up to date with its record
 * @param {cytoscape.Core} cy
 * @param {string} id
 * @param {object|undefined} rec current record, undefined if deleted
 * @returns {boolean} true if clustering is affected
 */
function syncNode(cy, id, rec) {
  let ele = cy.getElementById(id)
  if (rec && ele.isEdge()) {
    ele.remove()
    ele = cy.collection()
  }
  if (!rec) {
    if (ele.isEdge()) return false
    const had = ele.nonempty() && clusterKey(ele.data()) !== clusterKey({})
    if (ele.isNode() && ele.isParent()) ele.children().move({ parent: null })
    ele.remove()
    return had
  }
  const def = nodeElement({ id, ...rec })
  if (ele.empty()) {
    const added = addElement(cy, def)
    if (def.data.locked) added.ungrabify()
    added.scratch('_ov', def.style ?? null)
    return clusterKey(def.data) !== clusterKey({})
  }
  const before = clusterKey(ele.data())
  syncCommon(ele, def)
  const p = ele.position()
  if (
    Math.abs(p.x - def.position.x) > POSITION_EPSILON ||
    Math.abs(p.y - def.position.y) > POSITION_EPSILON
  ) {
    ele.position(def.position)
  }
  return before !== clusterKey(ele.data())
}

/**
 * Update data, classes and per-element style overrides of an existing element
 * @param {cytoscape.CollectionReturnValue} ele
 * @param {object} def element definition
 * @returns {void}
 */
function syncCommon(ele, def) {
  const { source, target, ...data } = def.data
  for (const k of Object.keys(ele.data())) {
    if (!(k in def.data) && !['source', 'target', 'parent'].includes(k)) ele.removeData(k)
  }
  ele.data(data)
  if (ele.isNode()) {
    if (def.data.locked) ele.ungrabify()
    else ele.grabify()
  }
  const kept = ele.classes().filter((c) => VIEW_CLASSES.has(c))
  ele.classes([def.classes, ...kept].filter(Boolean).join(' '))
  const old = ele.scratch('_ov')
  if (JSON.stringify(old) === JSON.stringify(def.style ?? null)) return
  if (old && Object.keys(old).length) ele.removeStyle(Object.keys(old).join(' '))
  if (def.style) ele.style(def.style)
  ele.scratch('_ov', def.style ?? null)
}

/**
 * Bring one edge in the graph up to date with its record
 * @param {cytoscape.Core} cy
 * @param {string} id
 * @param {object|undefined} rec
 * @returns {cytoscape.CollectionReturnValue|null} the edge if it is new or changed
 */
function syncEdge(cy, id, rec) {
  let ele = cy.getElementById(id)
  if (rec && ele.isNode()) {
    ele.remove()
    ele = cy.collection()
  }
  if (!rec) {
    if (ele.isNode()) return null
    ele.remove()
    return null
  }
  const def = edgeElement({ id, ...rec })
  if (ele.empty()) {
    if (cy.getElementById(rec.source).empty() || cy.getElementById(rec.target).empty()) return null
    const added = addElement(cy, def)
    added.scratch('_ov', def.style ?? null)
    return added
  }
  if (ele.data('source') !== rec.source || ele.data('target') !== rec.target) {
    ele = ele.move({ source: rec.source, target: rec.target })
  }
  syncCommon(ele, def)
  return ele
}

/**
 * Apply the changes of a transaction to the graph
 * @param {cytoscape.Core} cy
 * @param {MapStore} store
 * @param {{nodes?:Set<string>,edges?:Set<string>,styles?:Set<string>}} changed keys changed, by map
 * @param {boolean} [full] look at everything
 * @returns {void}
 */
function applyChanges(cy, store, changed, full = false) {
  const changedEdges = []
  const addedNodes = new Set()
  let clustering = full
  cy.batch(() => {
    for (const id of full ? store.nodes.keys() : (changed.nodes ?? [])) {
      if (store.nodes.has(id) && cy.getElementById(id).empty()) addedNodes.add(id)
      if (syncNode(cy, id, store.nodes.get(id))) clustering = true
    }
    const edgeIds = new Set(full || clustering ? store.edges.keys() : (changed.edges ?? []))
    if (addedNodes.size && !full && !clustering) {
      // Links received before an endpoint could not yet be added to Cytoscape.
      for (const [id, edge] of store.edges) {
        if (
          (addedNodes.has(edge.source) || addedNodes.has(edge.target)) &&
          cy.getElementById(id).empty()
        ) {
          edgeIds.add(id)
        }
      }
    }
    for (const id of edgeIds) {
      const e = syncEdge(cy, id, store.edges.get(id))
      if (e) changedEdges.push(e)
    }
  })
  if (changed.styles) {
    cy.scratch('_linkStyles', Object.fromEntries(store.styles.entries()))
    cy.style(compileStylesheet(Object.fromEntries(store.styles.entries())))
  }
  // a change of style can change the size of the nodes, which affects where the curves can go
  const edges = changed.styles ? cy.edges() : cy.collection(changedEdges)
  // an edge whose source or target is new also needs its curve
  applyCurves(edges, cy.scratch('curveMode'))
  if (clustering || (changed.edges && cy.scratch('hasClusters'))) {
    cy.scratch('hasClusters', applyClusterView(cy))
    applyCurves(cy.edges('.meta'), cy.scratch('curveMode'))
  }
}

/**
 * Show the content of store in cy and keep it up to date
 * @param {cytoscape.Core} cy
 * @param {MapStore} store
 * @returns {function} call to stop listening
 */
export function bindGraph(cy, store) {
  cy.scratch('curveMode', store.meta.get('settings')?.curve ?? 'Curved')
  cy.scratch('_linkStyles', Object.fromEntries(store.styles.entries()))
  cy.style(compileStylesheet(Object.fromEntries(store.styles.entries())))
  applyChanges(cy, store, {}, true)
  applyCurves(cy, cy.scratch('curveMode'))
  /**
   * Recompute curves when a factor moves.
   * @param {object} evt Cytoscape position event.
   * @returns {void}
   */
  const onPosition = (evt) =>
    applyCurves(evt.target.connectedEdges(), cy.scratch('curveMode'))
  // curves depend on the positions of both end points, so recompute them when nodes move
  cy.on('position', 'node', onPosition)
  /**
   * Apply shared map changes to the displayed graph.
   * @param {import('yjs').Transaction} tr Completed transaction.
   * @returns {void}
   */
  const onTransaction = (tr) => {
    const changed = {}
    for (const [type, keys] of tr.changed) {
      if (type === store.nodes) changed.nodes = keys
      else if (type === store.edges) changed.edges = keys
      else if (type === store.styles) changed.styles = keys
    }
    if (changed.nodes || changed.edges || changed.styles) {
      applyChanges(cy, store, changed)
    }
    if (tr.changed.has(store.meta)) syncSettings(cy, store)
  }
  store.doc.on('afterTransaction', onTransaction)
  return () => {
    store.doc.off('afterTransaction', onTransaction)
    cy.off('position', 'node', onPosition)
  }
}

/**
 * React to a change of the map-wide settings
 * @param {cytoscape.Core} cy
 * @param {MapStore} store
 * @returns {void}
 */
function syncSettings(cy, store) {
  const mode = store.meta.get('settings')?.curve ?? 'Curved'
  if (mode === cy.scratch('curveMode')) return
  cy.scratch('curveMode', mode)
  applyCurves(cy, mode)
}
