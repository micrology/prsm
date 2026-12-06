/*********************************************************************************************
PRSM Participatory System Mapper

Copyright (c) [2022] Nigel Gilbert email: prsm@prsm.uk
This software is licenced under the PolyForm Noncommercial License 1.0.0
<https://polyformproject.org/licenses/noncommercial/1.0.0>
See the file LICENSE.md for details.

Moves drawing selections with transient alignment guides.
********************************************************************************************/
import { regionSnap } from '../graph/region-geometry.js'
import { statusMsg } from '../shared/utils.js'

/** Manages a drawing move without writing intermediate positions to the shared map. */
export class DrawingMove {
  /** @param {object} drawing Drawing mode and its dependencies. */
  constructor(drawing) {
    this.drawing = drawing
    this.cy = drawing.cy
    this.store = drawing.store
    this.guides = document.createElement('div')
    this.guides.className = 'drawing-guides'
    this.guides.setAttribute('aria-hidden', 'true')
    this.guides.innerHTML = '<div class="drawing-guide-x"></div><div class="drawing-guide-y"></div>'
    this.cy.container().parentElement.append(this.guides)
    this.hideGuides()
    this.cy.on('grabon', 'node.region', (event) => this.start(event))
    this.cy.on('drag', 'node.region', (event) => this.drag(event))
    this.cy.on('dragfreeon', 'node.region', (event) => this.finish(event))
  }

  /** Capture the original selection and group members. @param {object} event Cytoscape event. */
  start(event) {
    if (!this.drawing.active || this.drawing.readOnly() || this.drawing.tool) return
    const node = event.target
    const selected = node.selected() ? this.cy.nodes('.region:selected') : node
    const ids = selected.map((element) => element.id())
    const included = new Set(ids)
    for (const id of ids) {
      const rec = this.store.regions.get(id)
      if (rec?.kind === 'group') rec.memberIds.forEach((member) => included.add(member))
    }
    const records = new Map([...included].map((id) => [id, this.store.regions.get(id)]))
    if ([...records.values()].some((rec) => !rec)) return
    this.gesture = {
      target: node.id(),
      start: event.position,
      ids,
      records,
      bounds: selected.boundingBox({
        includeLabels: true,
        includeOverlays: false,
        includeUnderlays: false,
      }),
      moved: false,
    }
  }

  /** Preview a move, including group members, and snap to nearby regions. @param {object} event Event. */
  drag(event) {
    const gesture = this.gesture
    if (!gesture || event.target.id() !== gesture.target) return
    if (this.changed()) return this.cancel(true)
    const dx = event.position.x - gesture.start.x
    const dy = event.position.y - gesture.start.y
    const b = gesture.bounds
    const moving = { x1: b.x1 + dx, x2: b.x2 + dx, y1: b.y1 + dy, y2: b.y2 + dy }
    const targets = this.cy.nodes('.region').filter((node) => {
      return !gesture.records.has(node.id()) && node.selectable()
    })
    const bounds = targets.map((node) =>
      node.boundingBox({ includeLabels: true, includeOverlays: false, includeUnderlays: false })
    )
    const snap = regionSnap(moving, bounds, 4 / this.cy.zoom())
    this.cy.batch(() => {
      for (const [id, rec] of gesture.records) {
        this.cy.getElementById(id).position({ x: rec.x + dx + snap.x, y: rec.y + dy + snap.y })
      }
    })
    gesture.moved = true
    this.showGuides(snap, moving)
  }

  /** Show screen-space guides spanning the aligned objects. @param {object} snap Snap result. @param {object} moving Moving bounds. */
  showGuides(snap, moving) {
    const rect = this.cy.container().getBoundingClientRect()
    const pan = this.cy.pan()
    const zoom = this.cy.zoom()
    const x = this.guides.firstElementChild
    const y = this.guides.lastElementChild
    x.hidden = snap.guideX === null
    y.hidden = snap.guideY === null
    x.classList.toggle('drawing-guide-center', snap.centerX)
    y.classList.toggle('drawing-guide-center', snap.centerY)
    if (!x.hidden) {
      const start = rect.top + pan.y + Math.min(moving.y1 + snap.y, snap.targetX.y1) * zoom - 5
      const end = rect.top + pan.y + Math.max(moving.y2 + snap.y, snap.targetX.y2) * zoom + 5
      x.style.setProperty('--guide-x', `${rect.left + pan.x + snap.guideX * zoom}px`)
      x.style.setProperty('--guide-start', `${start}px`)
      x.style.setProperty('--guide-length', `${end - start}px`)
    }
    if (!y.hidden) {
      const start = rect.left + pan.x + Math.min(moving.x1 + snap.x, snap.targetY.x1) * zoom - 5
      const end = rect.left + pan.x + Math.max(moving.x2 + snap.x, snap.targetY.x2) * zoom + 5
      y.style.setProperty('--guide-y', `${rect.top + pan.y + snap.guideY * zoom}px`)
      y.style.setProperty('--guide-start', `${start}px`)
      y.style.setProperty('--guide-length', `${end - start}px`)
    }
  }

  /** Check whether any dragged record was changed by another transaction. @returns {boolean} Changed. */
  changed() {
    return [...this.gesture.records].some(([id, rec]) => this.store.regions.get(id) !== rec)
  }

  /** Commit the whole selection in a single undo step. @param {object} event Cytoscape event. */
  finish(event) {
    const gesture = this.gesture
    if (!gesture || event.target.id() !== gesture.target) return
    if (this.changed()) return this.cancel(true)
    this.gesture = null
    this.hideGuides()
    if (!gesture.moved || !this.drawing.active || this.drawing.readOnly()) return
    const positions = Object.fromEntries(
      gesture.ids.map((id) => [id, this.cy.getElementById(id).position()])
    )
    this.store.undoManager.stopCapturing()
    this.store.moveRegions(positions)
    this.store.undoManager.stopCapturing()
  }

  /** Cancel a gesture and restore the latest shared positions. @param {boolean} [changed] Remote change. */
  cancel(changed = false) {
    if (!this.gesture) return
    this.gesture = null
    this.hideGuides()
    this.drawing.binding.setPicking(!this.drawing.tool)
    if (changed) statusMsg('Drawing changed during the move; move cancelled')
  }

  /** Hide transient alignment guides. */
  hideGuides() {
    this.guides.firstElementChild.hidden = true
    this.guides.lastElementChild.hidden = true
  }
}
