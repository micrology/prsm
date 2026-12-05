/*********************************************************************************************
PRSM Participatory System Mapper

Copyright (c) [2022] Nigel Gilbert email: prsm@prsm.uk
This software is licenced under the PolyForm Noncommercial License 1.0.0
<https://polyformproject.org/licenses/noncommercial/1.0.0>
See the file LICENSE.md for details.

Keeps drawing nodes in step with shared region records.
********************************************************************************************/
import { regionElement } from './region-element.js'

/**
 * Bind drawing records to Cytoscape nodes.
 * @param {cytoscape.Core} cy Displayed graph.
 * @param {import('./store.js').MapStore} store Shared map.
 * @param {function(string):void} onError Report an id collision.
 * @returns {{setDrawingMode:function(boolean):void,setPicking:function(boolean):void,destroy:function():void}} Binding controls.
 */
export function bindRegions(cy, store, onError) {
  let drawing = false
  let picking = true
  const collisions = new Set()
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
    if (!rec) {
      if (node.hasClass('region')) node.remove()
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
      node.position(definition.position)
      node.data('kind', rec.kind)
      node.classes(definition.classes)
      node.removeStyle()
    }
    const grouped = members.has(id)
    node.style({ ...style, events: drawing && picking && !grouped ? 'yes' : 'no' })
    if (drawing && !grouped) node.selectify().grabify()
    else node.unselect().unselectify().ungrabify()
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
    cy.batch(() => ids.forEach(sync))
  }
  store.doc.on('afterTransaction', onTransaction)
  cy.batch(() => [...store.regions.keys()].forEach(sync))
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
