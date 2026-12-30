/*********************************************************************************************
PRSM Participatory System Mapper

Copyright (c) [2022] Nigel Gilbert email: prsm@prsm.uk
This software is licenced under the PolyForm Noncommercial License 1.0.0
<https://polyformproject.org/licenses/noncommercial/1.0.0>
See the file LICENSE.md for details.

Resizes drawing selections in the map coordinate space.
********************************************************************************************/
import { resizeHandleBounds, resizeRegion } from '../graph/region-geometry.js'
import { regionStyle } from '../graph/region-element.js'
import { regionBounds } from '../graph/regions-model.js'
import { statusMsg } from '../shared/utils.js'
import { fitTextNode } from './drawing-text.js'

const HANDLES = {
  nw: 'top left',
  n: 'top',
  ne: 'top right',
  e: 'right',
  se: 'bottom right',
  s: 'bottom',
  sw: 'bottom left',
  w: 'left',
}
/**
 * Find the unpadded node bodies, excluding borders and selection underlays.
 * @param {object} nodes Selected Cytoscape nodes.
 * @param {import('../graph/store.js').MapStore} store Shared map.
 * @returns {object} Bounds in model coordinates.
 */
function selectionBounds(nodes, store) {
  const bounds = { x1: Infinity, y1: Infinity, x2: -Infinity, y2: -Infinity }
  nodes.forEach((node) => {
    const { x, y } = node.position()
    const rec = store.regions.get(node.id())
    const stroke = rec?.kind === 'line' ? (rec.strokeWidth ?? 1) : 0
    const width = Math.max(node.width() - stroke, 1)
    const height = Math.max(node.height() - stroke, 1)
    bounds.x1 = Math.min(bounds.x1, x - width / 2)
    bounds.x2 = Math.max(bounds.x2, x + width / 2)
    bounds.y1 = Math.min(bounds.y1, y - height / 2)
    bounds.y2 = Math.max(bounds.y2, y + height / 2)
  })
  return bounds
}

/** Provides resize handles for the current drawing selection. */
export class DrawingResize {
  /** @param {object} drawing Drawing mode and its dependencies. */
  constructor(drawing) {
    this.drawing = drawing
    this.cy = drawing.cy
    this.store = drawing.store
    this.overlay = document.createElement('div')
    this.overlay.className = 'drawing-resize'
    this.overlay.hidden = true
    for (const [direction, name] of Object.entries(HANDLES)) {
      const button = document.createElement('button')
      button.type = 'button'
      button.className = `drawing-resize-handle drawing-resize-${direction}`
      button.dataset.direction = direction
      button.setAttribute('aria-label', `Resize drawing from ${name}`)
      button.setAttribute(
        'aria-description',
        'Use arrow keys, or activate and click a destination.'
      )
      this.overlay.append(button)
    }
    this.cy.container().parentElement.append(this.overlay)
    this.cy.on('select unselect position add remove pan zoom resize', () => this.schedule())
    this.overlay.addEventListener('pointerdown', (event) => this.pointerDown(event))
    this.overlay.addEventListener('pointermove', (event) => this.pointerMove(event))
    this.overlay.addEventListener('pointerup', (event) => this.pointerUp(event))
    this.overlay.addEventListener('pointercancel', () => this.cancel())
    this.overlay.addEventListener('lostpointercapture', () => {
      if (this.gesture && !this.awaiting) this.cancel()
    })
    this.overlay.addEventListener('keydown', (event) => this.keydown(event))
    this.overlay.addEventListener('click', (event) => {
      if (event.detail !== 0) return
      const button = event.target.closest('button[data-direction]')
      if (!button) return
      this.cancel()
      this.start(button.dataset.direction)
      if (!this.gesture) return
      const rect = button.getBoundingClientRect()
      this.origin = this.point({
        clientX: rect.left + rect.width / 2,
        clientY: rect.top + rect.height / 2,
      })
      this.awaiting = true
    })
    this.onDocumentPointerDown = (event) => this.place(event)
    document.addEventListener('pointerdown', this.onDocumentPointerDown, true)
  }

  /**
   * Remove document listeners and the overlay.
   * @returns {void}
   */
  destroy() {
    this.cancel()
    document.removeEventListener('pointerdown', this.onDocumentPointerDown, true)
    this.overlay.remove()
  }

  /** Update handles after Cytoscape has finished processing selection events. */
  schedule() {
    if (this.scheduled) return
    this.scheduled = true
    queueMicrotask(() => {
      this.scheduled = false
      this.render()
    })
  }

  /** Position handles over the current selection. */
  render() {
    const nodes = this.cy.nodes('.region:selected')
    if (
      !this.drawing.active ||
      this.drawing.tool ||
      !nodes.length ||
      this.drawing.readOnly() ||
      nodes.some((node) => this.store.regions.get(node.id())?.kind === 'collection')
    ) {
      this.overlay.hidden = true
      return
    }
    const rect = this.cy.container().getBoundingClientRect()
    const pan = this.cy.pan()
    const zoom = this.cy.zoom()
    const bounds = resizeHandleBounds(selectionBounds(nodes, this.store), zoom)
    const textOnly = nodes.length === 1 && this.store.regions.get(nodes[0].id())?.kind === 'text'
    for (const button of this.overlay.children) {
      const direction = button.dataset.direction
      button.hidden = textOnly && (direction === 'n' || direction === 's')
      const x = direction.includes('w')
        ? bounds.x1
        : direction.includes('e')
          ? bounds.x2
          : (bounds.x1 + bounds.x2) / 2
      const y = direction.includes('n')
        ? bounds.y1
        : direction.includes('s')
          ? bounds.y2
          : (bounds.y1 + bounds.y2) / 2
      button.style.setProperty('--resize-x', `${rect.left + pan.x + x * zoom}px`)
      button.style.setProperty('--resize-y', `${rect.top + pan.y + y * zoom}px`)
    }
    this.overlay.hidden = false
  }

  /** Capture all selected records and members before a resize. @param {string} direction Handle. */
  start(direction) {
    const nodes = this.cy.nodes('.region:selected')
    if (
      !this.drawing.active ||
      this.drawing.tool ||
      this.drawing.readOnly() ||
      !nodes.length ||
      nodes.some((node) => this.store.regions.get(node.id())?.kind === 'collection')
    ) {
      return
    }
    const ids = new Set(nodes.map((node) => node.id()))
    for (const id of [...ids]) {
      const rec = this.store.regions.get(id)
      if (rec?.kind === 'group') rec.memberIds.forEach((member) => ids.add(member))
    }
    const records = new Map()
    for (const id of ids) {
      const source = this.store.regions.get(id)
      const node = this.cy.getElementById(id)
      if (!source || node.empty()) return
      records.set(id, {
        source,
        geometry: {
          ...source,
          width: source.width ?? node.width(),
          height: source.height ?? node.height(),
        },
      })
    }
    const bounds = selectionBounds(nodes, this.store)
    if (bounds.x2 <= bounds.x1 || bounds.y2 <= bounds.y1) return
    this.gesture = { direction, records, bounds, patches: null }
  }

  /** Convert a pointer position to model coordinates. @param {PointerEvent} event Pointer. @returns {object} Position. */
  point(event) {
    const rect = this.cy.container().getBoundingClientRect()
    const pan = this.cy.pan()
    const zoom = this.cy.zoom()
    return {
      x: (event.clientX - rect.left - pan.x) / zoom,
      y: (event.clientY - rect.top - pan.y) / zoom,
    }
  }

  /** Start a pointer resize. @param {PointerEvent} event Pointer. */
  pointerDown(event) {
    if (event.button !== 0) return
    const button = event.target.closest('button[data-direction]')
    if (!button) return
    this.cancel()
    this.start(button.dataset.direction)
    if (!this.gesture) return
    event.preventDefault()
    button.focus({ preventScroll: true })
    this.origin = this.point(event)
    this.moved = false
    button.setPointerCapture(event.pointerId)
  }

  /** Preview a pointer resize. @param {PointerEvent} event Pointer. */
  pointerMove(event) {
    if (!this.gesture || this.awaiting || !event.target.hasPointerCapture(event.pointerId)) return
    const point = this.point(event)
    const dx = point.x - this.origin.x
    const dy = point.y - this.origin.y
    if (!this.moved && Math.hypot(dx, dy) * this.cy.zoom() < 4) return
    this.moved = true
    this.preview(dx, dy)
  }

  /** Commit a drag or wait for a click destination. @param {PointerEvent} event Pointer. */
  pointerUp(event) {
    if (!this.gesture || !event.target.hasPointerCapture(event.pointerId)) return
    if (this.moved) this.commit()
    else {
      this.awaiting = true
    }
  }

  /** Complete click-to-place without starting a map gesture. @param {PointerEvent} event Pointer. */
  place(event) {
    if (!this.awaiting || this.overlay.contains(event.target)) return
    if (!this.cy.container().contains(event.target) || event.button !== 0) return this.cancel()
    event.preventDefault()
    event.stopPropagation()
    const point = this.point(event)
    this.preview(point.x - this.origin.x, point.y - this.origin.y)
    this.commit()
  }

  /** Resize a handle one model unit using the keyboard. @param {KeyboardEvent} event Key. */
  keydown(event) {
    if (event.key === 'Escape' && this.gesture) {
      event.preventDefault()
      event.stopPropagation()
      this.cancel()
      return
    }
    const delta = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[
      event.key
    ]
    if (!delta) return
    event.preventDefault()
    event.stopPropagation()
    const direction = event.target.dataset.direction
    if (delta[0] && !direction.includes('w') && !direction.includes('e')) return
    if (delta[1] && !direction.includes('n') && !direction.includes('s')) return
    this.cancel()
    this.start(direction)
    if (!this.gesture) return
    this.preview(...delta)
    this.commit()
  }

  /** Preview resized geometry without writing to Yjs. @param {number} dx Horizontal delta. @param {number} dy Vertical delta. */
  preview(dx, dy) {
    const gesture = this.gesture
    if (!gesture) return
    if (this.changed()) return this.cancel(true)
    const { direction, bounds } = gesture
    if ((!direction.includes('w') && !direction.includes('e')) || !dx) dx = 0
    if ((!direction.includes('n') && !direction.includes('s')) || !dy) dy = 0
    const to = { ...bounds }
    const min = 1 / this.cy.zoom()
    if (direction.includes('w')) to.x1 = Math.min(bounds.x1 + dx, bounds.x2 - min)
    if (direction.includes('e')) to.x2 = Math.max(bounds.x2 + dx, bounds.x1 + min)
    if (direction.includes('n')) to.y1 = Math.min(bounds.y1 + dy, bounds.y2 - min)
    if (direction.includes('s')) to.y2 = Math.max(bounds.y2 + dy, bounds.y1 + min)
    if (gesture.records.size === 1 && [...gesture.records.values()][0].geometry.kind === 'text') {
      to.y1 = bounds.y1
      to.y2 = bounds.y2
    }
    gesture.patches = {}
    for (const [id, { geometry }] of gesture.records) {
      const patch = resizeRegion(geometry, bounds, to)
      if (geometry.kind === 'text') {
        Object.assign(patch, fitTextNode(this.cy.getElementById(id), { ...geometry, ...patch }))
      }
      gesture.patches[id] = patch
    }
    for (const [id, { geometry }] of gesture.records) {
      if (geometry.kind !== 'group') continue
      const members = geometry.memberIds.map((member) => ({
        ...gesture.records.get(member).geometry,
        ...gesture.patches[member],
      }))
      Object.assign(gesture.patches[id], regionBounds(members))
    }
    this.cy.batch(() => {
      for (const [id, { geometry }] of gesture.records) {
        const patch = gesture.patches[id]
        const rec = { ...geometry, ...patch }
        this.cy.getElementById(id).position({ x: rec.x, y: rec.y }).style(regionStyle(rec, true))
      }
    })
  }

  /** Check whether any affected record changed during the gesture. @returns {boolean} Changed. */
  changed() {
    return [...this.gesture.records].some(([id, rec]) => this.store.regions.get(id) !== rec.source)
  }

  /** Commit a resize as a single shared undo step. */
  commit() {
    if (!this.gesture) return
    if (this.changed() || this.drawing.readOnly()) return this.cancel(true)
    const patches = this.gesture.patches
    this.gesture = null
    this.awaiting = false
    if (patches) this.store.resizeRegions(patches)
    this.schedule()
  }

  /** Cancel a resize and restore shared geometry. @param {boolean} [changed] Records changed remotely. */
  cancel(changed = false) {
    if (!this.gesture) return
    this.gesture = null
    this.awaiting = false
    this.drawing.binding.setPicking(!this.drawing.tool)
    if (changed) statusMsg('Drawing changed during resize; resize cancelled')
    this.schedule()
  }
}
