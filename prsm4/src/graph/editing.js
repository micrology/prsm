/*********************************************************************************************

PRSM Participatory System Mapper

Copyright (c) [2022] Nigel Gilbert email: prsm@prsm.uk
This software is licenced under the PolyForm Noncommercial License 1.0.0
<https://polyformproject.org/licenses/noncommercial/1.0.0>
See the file LICENSE.md for details.

Enables direct editing of factors and links on the map.
********************************************************************************************/

/* ****************************************************************************************
editing.js: user gestures on the graph. Each gesture calls a MapStore method; the graph then
updates itself through binding.js.

Modes (as in the current app):
  select   - default: click/box select, drag factors, drag a selected link to bend it
  addNode  - click on the background to create a factor
  addLink  - drag from a factor to another factor to create a link
**************************************************************************************** */
import cytoscape from 'cytoscape'
import edgehandles from 'cytoscape-edgehandles'
import { applyCurves } from './graph.js'
import { nodeCss, setCollapsed } from './cluster.js'
import { splitText } from './text.js'
import { ElementEditor } from './elementeditor.js'
import { suspendBoxSelection } from './box-selection.js'

cytoscape.use(edgehandles)

const SNAP_TO_STRAIGHT = 0.04
const MAX_ROUNDNESS = 2
const PORTAL_CLICK_DELAY = 500

/**
 * Convert the position of the pointer relative to a link's end points into a curve
 * @param {{x:number,y:number}} src
 * @param {{x:number,y:number}} tgt
 * @param {{x:number,y:number}} pt pointer position (model coordinates)
 * @returns {{side:number,roundness:number}|undefined} undefined means straight
 */
export function curveFromPointer(src, tgt, pt) {
  const dx = tgt.x - src.x
  const dy = tgt.y - src.y
  const len = Math.hypot(dx, dy)
  if (len < 1) return undefined
  // signed perpendicular distance of the pointer from the chord, positive on the (-dy, dx) side
  const d = ((pt.x - src.x) * -dy + (pt.y - src.y) * dx) / len
  const roundness = Math.min((2 * Math.abs(d)) / len, MAX_ROUNDNESS)
  if (roundness < SNAP_TO_STRAIGHT) return undefined
  return { side: d < 0 ? -1 : 1, roundness: Math.round(roundness * 100) / 100 }
}

/**
 * Attach the editing behaviour to a graph
 */
export class Editor {
  /** the editor of the pane the user last used (several graphs may share a page) */
  static active = null

  /**
   * Connect graph gestures and keyboard actions to the shared map.
   * @param {cytoscape.Core} cy graph, already bound to store
   * @param {MapStore} store
   * @param {object} [options]
   * @param {function} [options.onMode] called with the new mode name
   * @param {function} [options.defaultNodeStyle] returns the style id for new factors
   * @param {function} [options.defaultEdgeStyle] returns the style id for new links
   * @param {function} [options.onMessage] called with a message to show the user
   * @param {function} [options.onError] called when a link cannot be created
   */
  constructor(cy, store, options = {}) {
    this.cy = cy
    this.store = store
    this.options = options
    this.elementEditor = new ElementEditor(cy, store)
    this.mode = 'select'
    this.pendingMoves = new Set()
    this.ghost = cy.container().ownerDocument.createElement('div')
    this.ghost.className = 'factor-placement-ghost'
    this.ghost.hidden = true
    this.ghost.innerText = 'Click on the map to add a factor'
    cy.container().append(this.ghost)
    this.moveGhost = (event) => {
      if (this.mode !== 'addNode') return
      const bounds = cy.container().getBoundingClientRect()
      this.ghost.style.setProperty('--x', `${event.clientX - bounds.left}px`)
      this.ghost.style.setProperty('--y', `${event.clientY - bounds.top}px`)
      this.ghost.hidden = false
    }
    this.hideGhost = () => (this.ghost.hidden = true)
    cy.container().addEventListener('pointermove', this.moveGhost)
    cy.container().addEventListener('pointerleave', this.hideGhost)
    this.handles = this.createEdgeHandles()
    this.onDragFree = (evt) => {
      this.cancelPortal()
      if (!evt.target.hasClass('region')) this.queueMove(evt.target)
    }
    this.onTapBound = (evt) => this.onTap(evt)
    this.onDoubleTapBound = (evt) => this.onDoubleTap(evt.target)
    this.onContextTap = (evt) => {
      if (this.options.isReadOnly?.()) return
      const node = evt.target
      if (node.hasClass('region')) return
      const cluster = node.data('cluster')
      const id = cluster ? node.id() : node.data('inCluster')
      if (id) setCollapsed(store, id, cluster ? cluster.collapsed === false : true)
    }
    cy.on('dragfree', 'node', this.onDragFree)
    cy.on('tap', this.onTapBound)
    cy.on('dbltap', 'node, edge', this.onDoubleTapBound)
    cy.on('cxttap', 'node', this.onContextTap)
    this.prepareAltGesture = (evt) => {
      if (
        !evt.altKey ||
        evt.button !== 0 ||
        this.mode !== 'select' ||
        this.options.isReadOnly?.()
      ) {
        return
      }
      if (evt.target.tagName !== 'CANVAS') return
      this.altUngrabify = cy.autoungrabify()
      cy.autoungrabify(true)
    }
    cy.container().addEventListener('mousedown', this.prepareAltGesture, true)
    this.restoreAltGesture = () => {
      if (this.altUngrabify === undefined) return
      cy.autoungrabify(this.altUngrabify)
      this.altUngrabify = undefined
    }
    cy.on('tapstart', this.restoreAltGesture)
    cy.container().ownerDocument.addEventListener('mouseup', this.restoreAltGesture, true)
    this.onAltLinkStart = (evt) => {
      if (!evt.originalEvent?.altKey || this.mode !== 'select' || this.options.isReadOnly?.()) {
        return
      }
      if (evt.target.data('cluster') || evt.target.hasClass('region')) return
      this.setMode('addLink')
      this.handles.start(evt.target)
    }
    this.onBendStart = (evt) => this.startBend(evt)
    this.onLinkComplete = (evt, source, target, added) => this.onLinkDrawn(source, target, added)
    this.activate = () => {
      Editor.active = this
    }
    cy.on('tapstart', 'node', this.onAltLinkStart)
    cy.on('tapstart', 'edge:selected', this.onBendStart)
    cy.on('ehcomplete', this.onLinkComplete)
    cy.container().addEventListener('pointerdown', this.activate, true)
    /**
     * Handle keyboard actions only for the active graph editor.
     * @param {KeyboardEvent} evt Key event.
     * @returns {boolean|void} False if another editor is active.
     */
    this.onKey = (evt) => Editor.active === this && this.handleKey(evt)
    cy.container().ownerDocument.addEventListener('keydown', this.onKey)
  }

  /**
   * Remove the document keyboard listener and destroy link-drawing handles.
   * @returns {void}
   */
  destroy() {
    this.cancelPortal()
    this.placementDialog?.close()
    this.cy.container().ownerDocument.removeEventListener('keydown', this.onKey)
    this.cy.container().removeEventListener('pointermove', this.moveGhost)
    this.cy.container().removeEventListener('pointerleave', this.hideGhost)
    this.cy.container().removeEventListener('mousedown', this.prepareAltGesture, true)
    this.cy.container().ownerDocument.removeEventListener('mouseup', this.restoreAltGesture, true)
    this.cy.container().removeEventListener('pointerdown', this.activate, true)
    this.cy.off('tapstart', this.restoreAltGesture)
    this.cy.off('dragfree', 'node', this.onDragFree)
    this.cy.off('tap', this.onTapBound)
    this.cy.off('dbltap', 'node, edge', this.onDoubleTapBound)
    this.cy.off('cxttap', 'node', this.onContextTap)
    this.cy.off('tapstart', 'node', this.onAltLinkStart)
    this.cy.off('tapstart', 'edge:selected', this.onBendStart)
    this.cy.off('ehcomplete', this.onLinkComplete)
    this.ghost.remove()
    this.handles.destroy()
  }

  /**
   * Create link-drawing handles constrained by the map's link rules.
   * @returns {object} an edgehandles instance, in draw mode only while adding links
   */
  createEdgeHandles() {
    return this.cy.edgehandles({
      /**
       * Allow duplicate previews so an attempted duplicate can be reported on release.
       * @param {cytoscape.NodeSingular} src Source factor.
       * @param {cytoscape.NodeSingular} tgt Target factor.
       * @returns {boolean} Whether the connection may be previewed.
       */
      canConnect: (src, tgt) => this.store.canLink(src.id(), tgt.id(), true),
      hoverDelay: 0,
      snap: false,
      noEdit: true,
      disableBrowserGestures: true,
    })
  }

  /**
   * Switch between selecting, adding factors and adding links.
   * @param {'select'|'addNode'|'addLink'} mode
   * @returns {void}
   */
  setMode(mode) {
    this.cancelPortal()
    this.mode = mode
    this.hideGhost()
    const linking = mode === 'addLink'
    if (linking) this.cy.elements(':selected').unselect()
    // edgehandles locks the factors while draw mode is on, and restores them when it ends
    if (linking) this.handles.enableDrawMode()
    else this.handles.disableDrawMode()
    this.cy.container().classList.toggle('adding-node', mode === 'addNode')
    this.cy.container().classList.toggle('adding-link', linking)
    this.options.onMode?.(mode)
  }

  /**
   * Remember that a node has been moved; all the moves of one gesture are saved together
   * @param {cytoscape.NodeSingular} node
   * @returns {void}
   */
  queueMove(node) {
    const first = this.pendingMoves.size === 0
    const moved = node.selected() ? this.cy.nodes(':selected').not('.region') : node
    moved.union(moved.descendants()).forEach((n) => this.pendingMoves.add(n.id()))
    if (first) queueMicrotask(() => this.flushMoves())
  }

  /**
   * Save the pending factor positions as one map update.
   * @returns {void}
   */
  flushMoves() {
    const positions = {}
    for (const id of this.pendingMoves) {
      const { x, y } = this.cy.getElementById(id).position()
      positions[id] = { x, y }
    }
    this.pendingMoves.clear()
    this.store.moveNodes(positions)
  }

  /**
   * A click on the background in addNode mode creates a factor
   * @param {object} evt Cytoscape tap event
   * @returns {void}
   */
  onTap(evt) {
    this.cancelPortal()
    if (
      this.mode === 'select' &&
      evt.target !== this.cy &&
      evt.target.isNode() &&
      !evt.target.hasClass('region') &&
      typeof evt.target.data('portal') === 'string' &&
      evt.target.data('portal').trim() &&
      !evt.originalEvent?.altKey &&
      !evt.originalEvent?.ctrlKey &&
      !evt.originalEvent?.metaKey &&
      !evt.originalEvent?.shiftKey &&
      this.options.canOpenPortal?.()
    ) {
      const room = evt.target.data('portal')
      const id = evt.target.id()
      this.portalTimer = setTimeout(() => {
        this.portalTimer = null
        if (
          this.mode === 'select' &&
          this.options.canOpenPortal?.() &&
          this.store.nodes.get(id)?.portal === room
        ) {
          this.options.onOpenPortal?.(room)
        }
      }, PORTAL_CLICK_DELAY)
      return
    }
    if (this.options.isReadOnly?.()) return
    if (this.placementDialog) return
    if (evt.target !== this.cy) return
    if (this.mode !== 'addNode' && !(this.mode === 'select' && evt.originalEvent?.altKey)) return
    const style = this.options.defaultNodeStyle?.() ?? 'group0'
    const { x, y } = evt.position
    this.setMode('select')
    this.options.onAddingFactor?.({ x, y })
    this.openInput(
      evt.renderedPosition,
      style,
      (label) => {
        this.store.addNode({ label: splitText(label), style, x, y })
      },
      () => this.options.onAddingFactor?.(null)
    )
  }

  /**
   * Cancel a pending single-click navigation.
   * @returns {void}
   */
  cancelPortal() {
    clearTimeout(this.portalTimer)
    this.portalTimer = null
  }

  /**
   * The user has finished dragging a new link between two factors
   * @param {cytoscape.NodeSingular} source
   * @param {cytoscape.NodeSingular} target
   * @param {cytoscape.EdgeSingular} ghost the edge created by edgehandles, which we discard
   * @returns {void}
   */
  onLinkDrawn(source, target, ghost) {
    ghost.remove()
    const style = this.options.defaultEdgeStyle?.() ?? 'edge0'
    const sourceId = source.id()
    const targetId = target.id()
    const id = this.store.addEdge({ source: sourceId, target: targetId, label: '', style })
    if (!id) {
      const message = this.store.canLink(sourceId, targetId, true)
        ? 'A link in this direction already exists between these factors.'
        : 'Could not create the link between these factors.'
      this.options.onError?.(message)
    }
    this.setMode('select')
  }

  /**
   * Dragging a selected link bends it. The curve follows the pointer; it is saved on release.
   * @param {object} evt Cytoscape tapstart event
   * @returns {void}
   */
  startBend(evt) {
    if (this.options.isReadOnly?.()) return
    if (this.mode !== 'select') return
    const edge = evt.target
    const cy = this.cy
    const [src, tgt] = [edge.source().position(), edge.target().position()]
    let curve = edge.data('curve')
    let moved = false
    const releaseBoxSelection = suspendBoxSelection(cy)
    const panning = cy.userPanningEnabled()
    cy.userPanningEnabled(false)
    /**
     * Preview the curve as the pointer moves.
     * @param {object} e Cytoscape drag event.
     * @returns {void}
     */
    const onDrag = (e) => {
      moved = true
      curve = curveFromPointer(src, tgt, e.position)
      edge.data('curve', curve)
      edge.scratch('_curvePreview', true)
      applyCurves(edge, cy.scratch('curveMode'))
    }
    cy.on('tapdrag', onDrag)
    cy.one('tapend', () => {
      cy.off('tapdrag', onDrag)
      cy.userPanningEnabled(panning)
      releaseBoxSelection()
      if (moved) {
        edge.removeScratch('_curvePreview')
        this.store.transact(() => {
          this.store.update('edges', edge.id(), { curve })
          this.store.setOverrides('edges', [edge.id()], { 'curve-style': 'unbundled-bezier' })
        })
      }
    })
  }

  /**
   * Double-click edits a factor, cluster or link.
   * @param {cytoscape.SingularElementReturnValue} ele
   * @returns {void}
   */
  onDoubleTap(ele) {
    this.cancelPortal()
    if (this.options.isReadOnly?.()) return
    if (ele.hasClass('meta') || ele.hasClass('region')) return
    this.elementEditor.open(ele)
  }

  /**
   * Show the factor placement dialog at a position in the graph.
   * @param {{x:number,y:number}} pos centre of the box, in pixels within the graph container
   * @param {string} style style id for the new factor
   * @param {function} onDone called with the text if accepted
   * @param {function} [onClose] called when the box has gone, however it was closed
   * @param {object} [options] Dialog title, initial value and validation options.
   * @returns {void}
   */
  openInput(pos, style, onDone, onClose, options = {}) {
    const {
      title = 'Add Factor',
      inputLabel = 'Factor label',
      cancelLabel = 'Cancel adding factor',
      value = '',
      allowEmpty = false,
    } = options
    const container = this.cy.container()
    const box = container.ownerDocument.createElement('dialog')
    box.className = 'factor-placement-editor'
    box.style.setProperty(
      '--factor-placement-border',
      nodeCss(this.store, { style })['background-color'] ?? ''
    )
    box.setAttribute('aria-label', title)
    box.innerHTML = `
      <form novalidate>
        <div class="factor-placement-header">
          <h1>Add Factor</h1>
          <button type="button" class="factor-placement-cancel" aria-label="Cancel adding factor">&times;</button>
        </div>
        <div class="factor-placement-body">
          <textarea class="cy-label-editor" aria-label="Factor label" aria-required="true" id="factor-label" autofocus></textarea>
          <button type="submit" class="factor-placement-save">save</button>
        </div>
        <span class="factor-placement-message" role="alert"></span>
      </form>`
    container.ownerDocument.body.append(box)
    this.placementDialog = box
    const form = box.querySelector('form')
    const input = box.querySelector('textarea')
    const message = box.querySelector('.factor-placement-message')
    box.querySelector('h1').textContent = title
    box.querySelector('.factor-placement-cancel').setAttribute('aria-label', cancelLabel)
    input.setAttribute('aria-label', inputLabel)
    input.value = value
    if (allowEmpty) input.removeAttribute('aria-required')
    box.addEventListener('close', () => {
      if (message.textContent) this.options.onMessage?.('')
      this.placementDialog = null
      box.remove()
      onClose?.()
    })
    box.querySelector('.factor-placement-cancel').addEventListener('click', () => box.close())
    form.addEventListener('submit', (event) => {
      event.preventDefault()
      const error =
        !allowEmpty && !input.value.trim()
          ? 'Enter a label'
          : (options.isReadOnly ?? this.options.isReadOnly)?.()
            ? 'This map is read-only'
            : ''
      if (error) {
        message.textContent = error
        if (!allowEmpty && !input.value.trim()) input.setAttribute('aria-invalid', 'true')
        this.options.onMessage?.(error)
        input.focus()
        return
      }
      onDone(input.value)
      box.close()
    })
    input.addEventListener('input', () => {
      if (!message.textContent || !input.value.trim()) return
      message.textContent = ''
      input.removeAttribute('aria-invalid')
      this.options.onMessage?.('')
    })
    input.addEventListener('keydown', (e) => {
      e.stopPropagation()
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault()
        if (!e.isComposing && e.keyCode !== 229) form.requestSubmit()
      }
    })
    box.showModal()
    const bounds = container.getBoundingClientRect()
    const size = box.getBoundingClientRect()
    const viewport = container.ownerDocument.defaultView
    const x = Math.max(
      8,
      Math.min(bounds.left + pos.x - size.width / 2, viewport.innerWidth - size.width - 8)
    )
    const y = Math.max(
      8,
      Math.min(
        bounds.top + pos.y - size.height / 2,
        Math.min(viewport.innerHeight, bounds.bottom) - size.height - 8
      )
    )
    box.style.setProperty('--x', `${x}px`)
    box.style.setProperty('--y', `${y}px`)
  }

  /**
   * Keyboard shortcuts: Delete, Undo, Redo, Escape
   * @param {KeyboardEvent} evt
   * @returns {void}
   */
  handleKey(evt) {
    if (this.options.isReadOnly?.()) return
    if (this.placementDialog?.open) return
    if (evt.target.matches?.('input, textarea, [contenteditable]')) return
    const mod = evt.metaKey || evt.ctrlKey
    if (mod && evt.key.toLowerCase() === 'z') {
      evt.preventDefault()
      if (evt.shiftKey) this.store.redo()
      else this.store.undo()
    } else if (evt.key === 'Delete' || evt.key === 'Backspace') {
      this.deleteSelection()
    } else if (evt.key === 'Escape') {
      this.setMode('select')
    }
  }

  /**
   * Remove the selected factors and links from the shared map.
   * @returns {void}
   */
  deleteSelection() {
    const sel = this.cy.elements(':selected').not('.region')
    if (sel.empty()) return
    this.store.remove(
      sel.nodes().map((n) => n.id()),
      sel.edges().map((e) => e.id())
    )
  }
}
