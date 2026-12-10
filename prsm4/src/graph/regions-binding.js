/*********************************************************************************************
PRSM Participatory System Mapper

Copyright (c) [2022] Nigel Gilbert email: prsm@prsm.uk
This software is licenced under the PolyForm Noncommercial License 1.0.0
<https://polyformproject.org/licenses/noncommercial/1.0.0>
See the file LICENSE.md for details.

Keeps drawing nodes in step with shared region records.
********************************************************************************************/
import { regionElement } from './region-element.js'
import { collectionMembers } from './regions-model.js'

/**
 * Bind drawing records to Cytoscape nodes.
 * @param {cytoscape.Core} cy Displayed graph.
 * @param {import('./store.js').MapStore} store Shared map.
 * @param {function(string):void} onError Report an id collision.
 * @param {function(string):void} [onWarning] Report a membership conflict.
 * @returns {{setDrawingMode:function(boolean):void,setPicking:function(boolean):void,destroy:function():void}} Binding controls.
 */
export function bindRegions(cy, store, onError, onWarning = onError) {
  let drawing = false
  let picking = true
  const collisions = new Set()
  let conflictKey = ''
  const groups = new Map()
  for (const [id, rec] of store.regions) {
    if (rec.kind === 'group') groups.set(id, rec.memberIds)
  }
  let members = new Set([...groups.values()].flat())
  /**
   * Synchronize a single record without overwriting a factor or link.
   * @param {string} id Region id.
   * @returns {void}
   */
  const sync = (id) => {
    let node = cy.getElementById(id)
    const rec = store.regions.get(id)
    if (!rec || (rec.kind === 'collection' && !collectionMembers(rec, store.nodes).length)) {
      if (node.hasClass('region')) {
        if (node.isParent()) node.children().move({ parent: null })
        node.remove()
      }
      collisions.delete(id)
      return
    }
    if (node.nonempty() && !node.hasClass('region')) {
      if (!collisions.has(id)) onError(`Drawing object ${id} conflicts with a factor or link`)
      collisions.add(id)
      return
    }
    collisions.delete(id)
    const { style, ...definition } = regionElement({ id, ...rec }, drawing)
    if (node.empty()) node = cy.add(definition)
    else {
      if (rec.kind !== 'collection') node.position(definition.position)
      node.data('kind', rec.kind)
      node.classes(definition.classes)
      node.removeStyle()
    }
    const grouped = members.has(id)
    node.style({ ...style, events: drawing && picking && !grouped ? 'yes' : 'no' })
    if (drawing && !grouped) {
      node.selectify()
      if (rec.kind === 'collection') node.ungrabify()
      else node.grabify()
    } else node.unselect().unselectify().ungrabify()
  }
  /** Reconcile concurrent Collection memberships in a stable order. */
  const syncCollections = () => {
    const parents = new Map()
    const conflicts = new Set()
    const collections = [...store.regions.entries()]
      .filter(([, rec]) => rec.kind === 'collection' && collectionMembers(rec, store.nodes).length)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    if (!collections.length) {
      conflictKey = ''
      return
    }
    const clustering = [...store.nodes.values()].some((node) => node.cluster || node.inCluster)
    for (const [id, rec] of collections) {
      if (!cy.getElementById(id).hasClass('region-collection')) continue
      for (const member of rec.memberIds) {
        if (parents.has(member)) conflicts.add(member)
        else parents.set(member, id)
      }
    }
    if (clustering && collections.length) conflicts.add('clustering')
    const key = JSON.stringify([...conflicts].sort())
    const reportConflict = conflicts.size && key !== conflictKey
    conflictKey = key
    cy.nodes()
      .not('.region')
      .forEach((node) => {
        if (node.data('cluster')) return
        const current = node.parent()
        const target = clustering ? null : (parents.get(node.id()) ?? null)
        if (current.hasClass('region-collection') && current.id() !== target) {
          node = node.move({ parent: null })
        }
        if (target && node.data('parent') !== target) node.move({ parent: target })
      })
    if (reportConflict) {
      const message = clustering
        ? 'Collections cannot be displayed while clustering is active'
        : 'Collection membership conflict: factors are assigned to one Collection only'
      queueMicrotask(() => {
        if (conflictKey === key) onWarning(message)
      })
    }
  }
  /**
   * Apply region changes and re-check ids affected by graph edits.
   * @param {import('yjs').Transaction} transaction Shared transaction.
   * @returns {void}
   */
  const onTransaction = (transaction) => {
    const ids = new Set()
    for (const map of [store.regions, store.nodes, store.edges]) {
      for (const id of transaction.changed.get(map) ?? []) ids.add(id)
    }
    const changedNodes = transaction.changed.get(store.nodes)
    if (changedNodes?.size) {
      for (const [id, rec] of store.regions) {
        if (rec.kind === 'collection' && rec.memberIds.some((member) => changedNodes.has(member))) {
          ids.add(id)
        }
      }
    }
    for (const id of transaction.changed.get(store.regions) ?? []) {
      const oldMembers = groups.get(id) ?? []
      const rec = store.regions.get(id)
      const newMembers = rec?.kind === 'group' ? rec.memberIds : []
      if (oldMembers.length || newMembers.length) {
        oldMembers.forEach((member) => ids.add(member))
        newMembers.forEach((member) => ids.add(member))
        if (newMembers.length) groups.set(id, newMembers)
        else groups.delete(id)
      }
    }
    members = new Set([...groups.values()].flat())
    if (!ids.size) return
    cy.batch(() => {
      ids.forEach(sync)
      syncCollections()
    })
  }
  store.doc.on('afterTransaction', onTransaction)
  cy.batch(() => {
    ;[...store.regions.keys()].forEach(sync)
    syncCollections()
  })
  return {
    /**
     * Toggle region picking and the drawing-mode appearance.
     * @param {boolean} value Whether drawing mode is active.
     * @returns {void}
     */
    setDrawingMode(value) {
      drawing = value
      cy.batch(() => [...store.regions.keys()].forEach(sync))
    },
    /**
     * Let creation gestures pass through regions while a tool is selected.
     * @param {boolean} value Whether regions accept pointer events.
     * @returns {void}
     */
    setPicking(value) {
      picking = value
      cy.batch(() => [...store.regions.keys()].forEach(sync))
    },
    /**
     * Stop watching shared records.
     * @returns {void}
     */
    destroy() {
      store.doc.off('afterTransaction', onTransaction)
    },
  }
}
