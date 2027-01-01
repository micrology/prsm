/*********************************************************************************************
PRSM Participatory System Mapper

Copyright (c) [2022] Nigel Gilbert email: prsm@prsm.uk
This software is licenced under the PolyForm Noncommercial License 1.0.0
<https://polyformproject.org/licenses/noncommercial/1.0.0>
See the file LICENSE.md for details.

Controls the background drawing layer.
********************************************************************************************/
import { alertMsg, elem, statusMsg } from '../shared/utils.js'
import { regionElement } from '../graph/region-element.js'
import { alignLineToAxis, regionFromDrag } from '../graph/region-geometry.js'
import { regionFill } from '../graph/regions-model.js'
import { colorWell } from '../graph/colorwell.js'
import { copyRegions, isDrawingClipboard, pasteRegions } from '../graph/regions-clipboard.js'
import { DrawingMove } from './drawing-move.js'
import { DrawingResize } from './drawing-resize.js'
import { fitText } from './drawing-text.js'

const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif']

const INITIAL_OPTIONS = {
  stroke: '#000000',
  strokeWidth: 1,
  fill: '#b8d8ef',
  rounded: false,
  strokeDashed: false,
  axisLocked: false,
  circle: false,
  fontSize: 32,
}

/**
 * Find factors whose shape bounds overlap a dragged Collection rectangle.
 * @param {object} cy Displayed graph.
 * @param {import('../graph/store.js').MapStore} store Shared map.
 * @param {object} record Dragged rectangle.
 * @returns {string[]} Factor IDs.
 */
function collectionMembers(cy, store, record) {
  const bounds = {
    x1: record.x - record.width / 2,
    x2: record.x + record.width / 2,
    y1: record.y - record.height / 2,
    y2: record.y + record.height / 2,
  }
  return cy
    .nodes()
    .not('.region')
    .filter((node) => {
      if (!store.nodes.has(node.id()) || node.data('cluster') || !node.visible()) return false
      const box = node.boundingBox({
        includeLabels: false,
        includeOverlays: false,
        includeUnderlays: false,
      })
      return (
        box.x1 <= bounds.x2 && box.x2 >= bounds.x1 && box.y1 <= bounds.y2 && box.y2 >= bounds.y1
      )
    })
    .map((node) => node.id())
}

/**
 * Draw and edit shared background regions.
 */
export class DrawingMode {
  /**
   * Connect the drawing layer to the map and its controls.
   * @param {object} app Application dependencies.
   */
  constructor({ cy, store, editor, binding, readOnly, onActiveChange = () => {} }) {
    this.cy = cy
    this.store = store
    this.editor = editor
    this.binding = binding
    this.readOnly = readOnly
    this.onActiveChange = onActiveChange
    this.active = false
    this.tool = ''
    this.options = { ...INITIAL_OPTIONS }
    this.box = elem('drawing-toolbox')
    this.toolbar = elem('drawing-toolbar')
    this.move = new DrawingMove(this)
    this.resize = new DrawingResize(this)
    this.connectControls()
    this.connectGraph()
    this.connectOptions()
    this.connectOrderMenu()
    this.connectHandle()
    this.connectToolbarKeys()
  }

  /** Connect drawing controls and keyboard shortcuts. */
  connectControls() {
    this.onDrawingToggle = (event) => this.setActive(event.target.checked)
    this.onToolbarClick = (event) => {
      const button = event.target.closest('button')
      if (!button || !this.active || this.readOnly()) return
      if (button.dataset.drawingTool) this.setTool(button.dataset.drawingTool)
      else this.action(button.dataset.drawingAction)
    }
    this.onImageChange = (event) => this.loadImage(event.target)
    this.onDocumentKey = (event) => this.onKey(event)
    this.onDocumentCopy = (event) => this.onCopy(event)
    this.onDocumentPaste = (event) => this.onPaste(event)
    elem('drawing').addEventListener('change', this.onDrawingToggle)
    this.toolbar.addEventListener('click', this.onToolbarClick)
    elem('drawing-image').addEventListener('change', this.onImageChange)
    document.addEventListener('keydown', this.onDocumentKey)
    document.addEventListener('copy', this.onDocumentCopy)
    document.addEventListener('paste', this.onDocumentPaste)
  }

  /** Connect map gestures to drawing operations. */
  connectGraph() {
    this.cy.on('add', 'node, edge', (event) => {
      if (this.active && !event.target.hasClass('region')) event.target.style('events', 'no')
    })
    this.cy.on('tapstart', (event) => this.beginGesture(event))
    this.cy.on('tap', (event) => this.placeText(event))
    this.cy.on('tapdrag', (event) => this.previewGesture(event))
    this.cy.on('tapend', (event) => this.finishGesture(event))
    this.cy.on('select', 'node.region', (event) => {
      if (!this.active) return
      if (event.target.hasClass('region-collection')) {
        this.cy.nodes('.region:selected').not(event.target).unselect()
      } else {
        this.cy.nodes('.region-collection:selected').unselect()
      }
    })
    this.cy.on('select unselect remove', 'node.region', () => this.showSelectedOptions())
    this.store.regions.observe((event) => {
      if (this.selectedIds().some((id) => event.keysChanged.has(id))) this.showSelectedOptions()
    })
    this.cy.on('dbltap', 'node.region', (event) => {
      if (!this.active || this.readOnly() || this.tool) return
      const id = event.target.id()
      const kind = this.store.regions.get(id)?.kind
      if (kind === 'text') this.editText(id)
      else if (['rect', 'ellipse', 'collection'].includes(kind)) {
        this.editDescription(id, event.renderedPosition)
      }
    })
  }

  /** Connect the drawing stacking-order menu. */
  connectOrderMenu() {
    const menu = elem('drawing-order-menu')
    this.cy.on('cxttap', 'node.region', (event) => {
      if (!this.active || this.readOnly() || this.tool) return
      this.orderTarget = event.target.id()
      this.cy.elements(':selected').unselect()
      event.target.select()
      const bounds = this.cy.container().getBoundingClientRect()
      menu.hidden = false
      const x = Math.min(bounds.left + event.renderedPosition.x, innerWidth - menu.offsetWidth)
      const y = Math.min(bounds.top + event.renderedPosition.y, innerHeight - menu.offsetHeight)
      menu.style.setProperty('--menu-x', `${Math.max(0, x)}px`)
      menu.style.setProperty('--menu-y', `${Math.max(0, y)}px`)
      menu.querySelector('button').focus()
    })
    menu.addEventListener('click', (event) => {
      const button = event.target.closest('button[data-order]')
      if (!button) return
      if (!this.readOnly() && this.store.regions.has(this.orderTarget)) {
        this.store.setRegionZOrder(this.orderTarget, button.dataset.order)
      }
      menu.hidden = true
      this.cy.container().focus({ preventScroll: true })
    })
    this.onOrderMenuOutside = (event) => {
      if (!menu.contains(event.target)) menu.hidden = true
    }
    document.addEventListener('pointerdown', this.onOrderMenuOutside)
    menu.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      menu.hidden = true
      this.cy.container().focus({ preventScroll: true })
    })
  }

  /**
   * Enable or disable drawing mode without changing the map.
   * @param {boolean} value Whether the drawing layer is being edited.
   * @returns {void}
   */
  setActive(value) {
    if (value && this.readOnly()) {
      elem('drawing').checked = false
      statusMsg('This map is read-only')
      return
    }
    if (this.active === value) return
    this.active = value
    this.onActiveChange(value)
    elem('drawing-order-menu').hidden = true
    if (!value) {
      this.move.cancel()
      this.resize.cancel()
      this.placingToolbox = false
      this.cancelCreation()
      this.closeText?.()
    }
    elem('drawing').checked = value
    this.editor.setMode('select')
    this.editor.elementEditor.close()
    this.cy.elements(':selected').unselect()
    this.setTool('')
    this.cy.container().classList.toggle('drawing-mode', value)
    this.box.hidden = !value
    this.cy.selectionType(value ? 'single' : 'additive')
    const graph = this.cy.elements().not('.region')
    if (value) graph.style('events', 'no')
    else graph.removeStyle('events')
    this.binding.setDrawingMode(value)
    for (const id of ['addNode', 'addLink', 'deleteNode']) {
      const button = elem(id)
      button.disabled = value || this.readOnly()
      button.classList.toggle(
        'disabled',
        button.disabled || (id === 'deleteNode' && this.cy.elements(':selected').empty())
      )
    }
    if (value) this.clampToolbox()
    this.resize.schedule()
  }

  /**
   * Select or deselect a creation tool.
   * @param {string} tool Tool name.
   * @returns {void}
   */
  setTool(tool) {
    if (tool === 'collection') {
      const cluster = this.store.meta.get('settings')?.cluster
      if (
        (cluster && cluster !== 'none') ||
        [...this.store.nodes.values()].some((n) => n.cluster || n.inCluster)
      ) {
        alertMsg('Remove clustering before creating a Collection', 'error')
        return
      }
    }
    this.resize.cancel()
    this.cancelCreation()
    this.tool = this.tool === tool ? '' : tool
    if (this.tool) this.cy.elements(':selected').unselect()
    this.showSelectedOptions()
    this.binding.setPicking(!this.tool)
    this.cy.container().classList.toggle('drawing-creating', Boolean(this.tool))
    this.resize.schedule()
  }

  /** Discard an unfinished creation gesture and restore map panning. */
  cancelCreation() {
    if (!this.start) return
    this.cy.userPanningEnabled(this.previousPanning)
    this.start = null
    this.preview?.remove()
    this.preview = null
  }

  /**
   * Run a toolbox action.
   * @param {string} action Action name.
   * @returns {void}
   */
  action(action) {
    const ids = this.selectedIds()
    if (action === 'image') {
      this.setTool('')
      this.cy.elements(':selected').unselect()
      return elem('drawing-image').click()
    }
    if (action === 'undo') return this.store.undo()
    if (action === 'redo') return this.store.redo()
    if (action === 'delete') return this.store.removeRegions(ids)
    if (action !== 'group') return
    if (ids.some((id) => this.store.regions.get(id)?.kind === 'collection')) {
      statusMsg('Collections cannot be grouped')
      return
    }
    try {
      if (ids.length === 1 && this.store.regions.get(ids[0])?.kind === 'group') {
        this.store.ungroupRegion(ids[0])
      } else {
        const measured = Object.fromEntries(
          ids.map((id) => {
            const node = this.cy.getElementById(id)
            return [id, { width: node.width(), height: node.height() }]
          })
        )
        const group = this.store.groupRegions(ids, measured)
        this.cy.elements(':selected').unselect()
        this.cy.getElementById(group).select()
      }
    } catch (error) {
      statusMsg(error.message)
    }
  }

  /** Get selected region IDs. @returns {string[]} Selected IDs. */
  selectedIds() {
    return this.cy.nodes('.region:selected').map((node) => node.id())
  }

  /** Start a creation gesture on the map. @param {object} event Cytoscape event. */
  beginGesture(event) {
    if (this.active) this.cy.container().focus({ preventScroll: true })
    if (!this.active || this.readOnly() || !this.tool || event.target !== this.cy) return
    this.start = { ...event.position }
    this.previousPanning = this.cy.userPanningEnabled()
    this.cy.userPanningEnabled(false)
  }

  /** Open a new text editor after the placement click has completed. @param {object} event Cytoscape event. */
  placeText(event) {
    if (!this.active || this.readOnly() || this.tool !== 'text' || event.target !== this.cy) return
    const record = {
      kind: 'text',
      x: event.position.x,
      y: event.position.y,
      width: 220,
      height: this.options.fontSize,
      text: 'Text',
      fontSize: this.options.fontSize,
      fontFamily: 'Oxygen',
      fill: this.options.stroke,
      rotation: 0,
      zIndex: this.nextZIndex(),
    }
    this.setTool('')
    this.editText(null, record)
  }

  /** Preview a dragged shape. @param {object} event Cytoscape event. */
  previewGesture(event) {
    if (!this.start) return
    const record = regionFromDrag(
      this.tool === 'text' ? 'rect' : this.tool,
      this.start,
      event.position,
      this.options,
      this.nextZIndex()
    )
    this.preview?.remove()
    this.preview = null
    if (!record) return
    if (this.tool === 'text') record.fill = 'rgba(0,0,0,0)'
    const { style, ...definition } = regionElement(
      { id: `preview-${crypto.randomUUID()}`, ...record },
      true
    )
    this.preview = this.cy.add(definition)
    this.preview.style({ ...style, events: 'no' })
    this.preview.unselectify().ungrabify()
  }

  /** Commit the creation as one shared change. @param {object} event Cytoscape event. */
  finishGesture(event) {
    if (!this.start) return
    const record = regionFromDrag(
      this.tool === 'text' ? 'rect' : this.tool,
      this.start,
      event.position,
      this.options,
      this.nextZIndex()
    )
    this.start = null
    this.preview?.remove()
    this.preview = null
    this.cy.userPanningEnabled(this.previousPanning)
    if (!record || !this.active || this.readOnly()) return
    if (this.tool === 'text') {
      const { x, y, width, height, rotation, zIndex } = record
      this.setTool('')
      this.editText(null, {
        kind: 'text',
        x,
        y,
        width,
        height,
        rotation,
        zIndex,
        text: 'Text',
        fontSize: this.options.fontSize,
        fontFamily: 'Oxygen',
        fill: this.options.stroke,
      })
      return
    }
    if (record.kind === 'collection') {
      record.memberIds = collectionMembers(this.cy, this.store, record)
    }
    let id
    try {
      id = this.store.addRegion(record)
    } catch (error) {
      if (record.kind === 'collection' && error.message !== 'No factors in the Collection') {
        alertMsg(error.message, 'error')
      } else {
        queueMicrotask(() => statusMsg(error.message))
      }
      return
    }
    this.setTool('')
    queueMicrotask(() => {
      if (!this.active) return
      this.cy.elements(':selected').unselect()
      this.cy.getElementById(id).select()
    })
  }

  /**
   * Edit the label of a drawing region.
   * @param {string} id Region identifier.
   * @param {{x:number,y:number}} pos Pointer position in the graph.
   * @returns {void}
   */
  editDescription(id, pos) {
    const rec = this.store.regions.get(id)
    if (!rec || this.readOnly() || this.editor.placementDialog) return
    this.editor.openInput(
      pos,
      this.editor.options.defaultNodeStyle?.() ?? 'group0',
      (label) => {
        const current = this.store.regions.get(id)
        if (!current) return alertMsg('This region no longer exists', 'error')
        if (label !== (rec.label ?? '') && label !== (current.label ?? '')) {
          this.store.updateRegion(id, { label })
        }
      },
      undefined,
      {
        title: 'Description',
        inputLabel: 'Description',
        cancelLabel: 'Cancel description',
        value: rec.label ?? '',
        allowEmpty: true,
        isReadOnly: () => !this.active || this.readOnly(),
      }
    )
  }

  /** Return an order above all current regions. @returns {number} New z-index. */
  nextZIndex() {
    return Math.max(-1, ...[...this.store.regions.values()].map((region) => region.zIndex ?? 0)) + 1
  }

  /** Connect tool options to the shared colour picker and selected region. */
  connectOptions() {
    for (const [id, key] of [
      ['drawing-width', 'strokeWidth'],
      ['drawing-font-size', 'fontSize'],
      ['drawing-dashed', 'strokeDashed'],
      ['drawing-axis', 'axisLocked'],
      ['drawing-rounded', 'rounded'],
      ['drawing-circle', 'circle'],
    ]) {
      const input = elem(id)
      const update = (event) => {
        const input = event.target
        if (input.type === 'number' && !input.checkValidity()) {
          if (event.type === 'change') {
            statusMsg(
              key === 'fontSize'
                ? 'Enter a whole font size of at least 5'
                : 'Enter a valid drawing option'
            )
          }
          return
        }
        this.setOption(key, input.type === 'checkbox' ? input.checked : Number(input.value))
      }
      input.addEventListener(input.type === 'number' ? 'input' : 'change', update)
      if (input.type === 'number') input.addEventListener('change', update)
    }
    for (const [id, key] of [
      ['drawing-stroke', 'stroke'],
      ['drawing-fill', 'fill'],
    ]) {
      const well = colorWell(this.options[key], {
        onInput: (color) => this.setOption(key, color),
        onCommit: (color) => this.setOption(key, color),
      })
      well.setAttribute('aria-labelledby', `${id}-label`)
      if (well.tagName !== 'INPUT') {
        well.setAttribute('role', 'button')
        well.tabIndex = 0
        well.addEventListener('keydown', (event) => {
          if (!['Enter', ' '].includes(event.key)) return
          event.preventDefault()
          well.click()
        })
      }
      elem(id).append(well)
    }
    this.toolbar.addEventListener('scroll', () => this.positionOptions())
  }

  /** Show options for the active tool or a single selected object. */
  showSelectedOptions() {
    const ids = this.selectedIds()
    const rec = ids.length === 1 ? this.store.regions.get(ids[0]) : null
    const kind = this.active ? this.tool || rec?.kind : ''
    const button = this.toolbar.querySelector(`[data-drawing-tool="${kind || ''}"]`)
    const panel = elem('drawing-options')
    this.toolbar.querySelectorAll('[data-drawing-tool]').forEach((item) => {
      item.setAttribute('aria-pressed', String(item === button))
    })
    panel.hidden = !button
    if (!button) return
    panel.setAttribute('aria-label', `${button.getAttribute('aria-label')} options`)
    panel.querySelectorAll('[data-kinds]').forEach((row) => {
      row.hidden = !row.dataset.kinds.split(' ').includes(kind)
    })
    elem('drawing-width-label').textContent = kind === 'line' ? 'Line width' : 'Border width'
    elem('drawing-dashed-label').textContent = kind === 'line' ? 'Dashed?' : 'Border dashed?'
    const width = elem('drawing-width')
    width.min = kind === 'line' ? '1' : '0'
    if (this.tool === 'line' && this.options.strokeWidth < 1) {
      this.options.strokeWidth = 1
      width.value = 1
    }
    elem('drawing-stroke-label').textContent = ['rect', 'collection', 'ellipse'].includes(kind)
      ? 'Border colour'
      : 'Colour'
    if (rec && !this.tool) this.loadSelectedOptions(rec)
    this.positionOptions()
  }

  /** Load a selected object's options into the controls. @param {object} rec Region record. */
  loadSelectedOptions(rec) {
    const fields = [
      ['drawing-width', 'strokeWidth', 1],
      ['drawing-font-size', 'fontSize', 32],
      ['drawing-dashed', 'strokeDashed', false],
      ['drawing-axis', 'axisLocked', false],
    ]
    for (const [id, key, fallback] of fields) {
      const current = rec[key] ?? fallback
      const value = key === 'fontSize' ? Math.max(5, Math.round(current)) : current
      this.options[key] = value
      const input = elem(id)
      if (input.type === 'checkbox') input.checked = value
      else input.value = value
    }
    if (['rect', 'collection'].includes(rec.kind)) {
      this.options.rounded = Boolean(rec.cornerRadius)
      elem('drawing-rounded').checked = this.options.rounded
    }
    if (rec.kind === 'ellipse') {
      this.options.circle = rec.width === rec.height
      elem('drawing-circle').checked = this.options.circle
    }
    for (const [id, key, value] of [
      [
        'drawing-stroke',
        'stroke',
        rec.kind === 'text'
          ? (rec.fill ?? '#000000')
          : (rec.stroke ?? (rec.kind === 'line' ? '#000000' : 'rgba(0,0,0,0)')),
      ],
      ['drawing-fill', 'fill', rec.kind === 'text' ? null : (rec.fill ?? 'rgba(0,0,0,0)')],
    ]) {
      if (!value) continue
      const color = key === 'fill' && /^rgba\(0,\s*0,\s*0,\s*0\)$/.test(value) ? '#ffffff' : value
      this.options[key] = color
      const well = elem(id).firstElementChild
      if (well.tagName === 'INPUT') well.value = color
      else well.style.backgroundColor = color
    }
  }

  /** Keep the contextual panel next to its button and inside the viewport. */
  positionOptions() {
    const panel = elem('drawing-options')
    const button = this.toolbar.querySelector('[data-drawing-tool][aria-pressed="true"]')
    if (panel.hidden || !button) return
    const bounds = button.getBoundingClientRect()
    const right = bounds.right + 8
    const x = right + panel.offsetWidth <= innerWidth ? right : bounds.left - panel.offsetWidth - 8
    panel.style.setProperty('--options-x', `${Math.max(0, x)}px`)
    panel.style.setProperty(
      '--options-y',
      `${Math.max(0, Math.min(bounds.top, innerHeight - panel.offsetHeight))}px`
    )
  }

  /**
   * Change a tool option and apply it to a compatible selected object.
   * @param {string} key Option name.
   * @param {string|number|boolean} value Option value.
   * @returns {void}
   */
  setOption(key, value) {
    this.options[key] = value
    const ids = this.selectedIds()
    if (ids.length !== 1 || this.readOnly()) return
    const rec = this.store.regions.get(ids[0])
    if (!rec) return
    let patch
    if (key === 'stroke' && rec.kind === 'text') patch = { fill: value }
    else if (key === 'fill' && ['rect', 'collection', 'ellipse'].includes(rec.kind)) {
      patch = { fill: regionFill(value) }
    } else if (key === 'rounded' && ['rect', 'collection'].includes(rec.kind)) {
      patch = { cornerRadius: value ? 10 : 0 }
    } else if (
      ['stroke', 'strokeWidth'].includes(key) &&
      ['rect', 'collection', 'ellipse', 'line'].includes(rec.kind)
    ) {
      patch = { [key]: value }
    } else if (
      key === 'strokeDashed' &&
      ['line', 'rect', 'collection', 'ellipse'].includes(rec.kind)
    ) {
      patch = { strokeDashed: value }
    } else if (key === 'axisLocked' && rec.kind === 'line') {
      patch = { axisLocked: value, ...(value ? alignLineToAxis(rec) : {}) }
    } else if (key === 'circle' && rec.kind === 'ellipse' && value) {
      const size = Math.max(rec.width, rec.height)
      patch = { width: size, height: size }
    } else if (key === 'fontSize' && rec.kind === 'text') {
      const node = this.cy.getElementById(ids[0])
      const updated = {
        ...rec,
        width: rec.width ?? node.width(),
        height: rec.height ?? node.height(),
        fontSize: value,
      }
      patch = { fontSize: value, width: updated.width, ...fitText(this.cy, updated) }
    }
    if (patch && Object.entries(patch).some(([field, next]) => rec[field] !== next)) {
      this.store.updateRegion(ids[0], patch)
    }
  }

  /**
   * Edit plain text, deleting it if the final text is empty.
   * @param {string|null} id Existing region ID, or null for a new object.
   * @param {object} [draft] New text object, not yet shared.
   * @returns {void}
   */
  editText(id, draft) {
    const rec = id ? this.store.regions.get(id) : draft
    if (!rec || this.readOnly()) return
    this.cy.elements(':selected').unselect()
    const dialog = document.createElement('dialog')
    dialog.className = 'drawing-text-editor'
    dialog.setAttribute('aria-label', 'Edit drawing text')
    const input = document.createElement('textarea')
    input.rows = 1
    input.setAttribute('aria-label', 'Drawing text')
    input.value = rec.text
    dialog.append(input)
    document.body.append(dialog)
    const controller = new AbortController()
    let committed = false
    const commit = () => {
      if (committed) return
      committed = true
      controller.abort()
      let selected = id
      if (!this.readOnly()) {
        if (!id && input.value.trim()) {
          const updated = { ...rec, text: input.value }
          selected = this.store.addRegion({ ...updated, ...fitText(this.cy, updated) })
        } else if (id && this.store.regions.has(id)) {
          if (!input.value.trim()) this.store.removeRegions([id])
          else if (input.value !== rec.text) {
            const node = this.cy.getElementById(id)
            const updated = {
              ...rec,
              text: input.value,
              width: rec.width ?? node.width(),
              height: rec.height ?? node.height(),
            }
            this.store.updateRegion(id, {
              text: input.value,
              width: updated.width,
              ...fitText(this.cy, updated),
            })
          }
        }
      }
      dialog.close()
      dialog.remove()
      this.closeText = null
      queueMicrotask(() => {
        if (!this.active || this.tool || !selected || !this.store.regions.has(selected)) return
        this.cy.elements(':selected').unselect()
        this.cy.getElementById(selected).select()
      })
    }
    this.closeText = commit
    document.addEventListener(
      'pointerdown',
      (event) => {
        if (!this.cy.container().contains(event.target)) return
        event.preventDefault()
        event.stopPropagation()
        commit()
        this.cy.container().focus({ preventScroll: true })
      },
      { capture: true, signal: controller.signal }
    )
    input.addEventListener('blur', commit)
    input.addEventListener('keydown', (event) => {
      event.stopPropagation()
      if (event.key === 'Escape') commit()
    })
    dialog.show()
    const bounds = this.cy.container().getBoundingClientRect()
    const pan = this.cy.pan()
    const zoom = this.cy.zoom()
    dialog.style.setProperty('--text-editor-size', `${(rec.fontSize ?? 32) * zoom}px`)
    dialog.style.setProperty('--text-editor-font', rec.fontFamily ?? 'Oxygen')
    dialog.style.setProperty('--text-editor-color', rec.fill ?? '#000000')
    const node = id ? this.cy.getElementById(id) : null
    const width = rec.width ?? node?.width() ?? 220
    const height = rec.height ?? node?.height() ?? rec.fontSize ?? 32
    dialog.style.setProperty('--text-editor-width', `${width * zoom}px`)
    dialog.style.setProperty('--text-editor-height', `${height * zoom}px`)
    const x = bounds.left + pan.x + rec.x * zoom
    const y = bounds.top + pan.y + rec.y * zoom
    dialog.style.setProperty(
      '--text-editor-x',
      `${Math.max(bounds.left, Math.min(x - dialog.offsetWidth / 2, bounds.right - dialog.offsetWidth))}px`
    )
    dialog.style.setProperty(
      '--text-editor-y',
      `${Math.max(bounds.top, Math.min(y - dialog.offsetHeight / 2, bounds.bottom - dialog.offsetHeight))}px`
    )
    input.focus()
    input.select()
    queueMicrotask(() => {
      if (this.closeText === commit) this.cy.elements(':selected').unselect()
    })
  }

  /** Read the image chosen with the Image tool. @param {HTMLInputElement} input Picker. */
  async loadImage(input) {
    const file = input.files[0]
    input.value = ''
    if (!file) return
    if (!IMAGE_TYPES.includes(file.type)) {
      statusMsg('Choose a PNG, JPEG or GIF image')
      return
    }
    await this.addImage(file)
  }

  /** Add a file dropped on the map to the background. @param {File} file Dropped file. */
  async dropFile(file) {
    if (!IMAGE_TYPES.includes(file.type)) {
      alertMsg('Not an image file', 'error')
      return
    }
    await this.addImage(file)
  }

  /** Read an image and insert it in the current viewport. @param {File} file Image file. */
  async addImage(file) {
    if (!this.active || this.readOnly()) return
    try {
      const src = await new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(reader.result)
        reader.onerror = () => reject(reader.error)
        reader.readAsDataURL(file)
      })
      const image = new Image()
      image.src = src
      await image.decode()
      if (!this.active || this.readOnly()) return
      const scale = Math.min(1, 300 / Math.max(image.naturalWidth, image.naturalHeight))
      const pan = this.cy.pan()
      const zoom = this.cy.zoom()
      const id = this.store.addRegion({
        kind: 'image',
        src,
        width: image.naturalWidth * scale,
        height: image.naturalHeight * scale,
        x: (this.cy.width() / 2 - pan.x) / zoom,
        y: (this.cy.height() / 2 - pan.y) / zoom,
        rotation: 0,
        zIndex: this.nextZIndex(),
      })
      this.setTool('')
      this.cy.elements(':selected').unselect()
      this.cy.getElementById(id).select()
    } catch (error) {
      statusMsg(`Could not load image: ${error.message}`)
    }
  }

  /** Handle drawing-only keyboard shortcuts. @param {KeyboardEvent} event Keyboard event. */
  onKey(event) {
    if (
      !this.active ||
      this.readOnly() ||
      event.target.closest?.('input, textarea, select, [contenteditable], #drawing-toolbox')
    ) {
      return
    }

    const mod = event.metaKey || event.ctrlKey
    if (mod && event.key.toLowerCase() === 'z') {
      event.preventDefault()
      if (event.shiftKey) this.store.redo()
      else this.store.undo()
    } else if (mod && event.key.toLowerCase() === 'y') {
      event.preventDefault()
      this.store.redo()
    } else if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault()
      this.action('delete')
    } else if (event.key === 'Escape') {
      this.setTool('')
    } else if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
      if (this.selectedIds().some((id) => this.store.regions.get(id)?.kind === 'collection')) {
        event.preventDefault()
        statusMsg('Collections cannot be moved')
        return
      }
      const delta = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[
        event.key
      ]
      const positions = Object.fromEntries(
        this.selectedIds().map((id) => {
          const rec = this.store.regions.get(id)
          return [id, { x: rec.x + delta[0], y: rec.y + delta[1] }]
        })
      )
      if (Object.keys(positions).length) {
        event.preventDefault()
        this.store.moveRegions(positions)
      }
    }
  }

  /** Copy selected regions using the browser clipboard event. @param {ClipboardEvent} event Event. */
  onCopy(event) {
    if (!this.active || event.target.closest?.('input, textarea, [contenteditable]')) return
    const ids = this.selectedIds()
    if (!ids.length) return
    if (!event.clipboardData) return statusMsg('Could not access the clipboard')
    try {
      event.clipboardData.setData('text/plain', JSON.stringify(copyRegions(this.store, ids)))
      event.preventDefault()
      statusMsg('Copied drawing objects')
    } catch (error) {
      event.preventDefault()
      statusMsg(`Could not copy drawing objects: ${error.message}`)
    }
  }

  /** Paste drawing clipboard content as one undoable change. @param {ClipboardEvent} event Event. */
  onPaste(event) {
    if (!this.active || event.target.closest?.('input, textarea, [contenteditable]')) return
    if (!event.clipboardData) return statusMsg('Could not access the clipboard')
    let data
    try {
      data = JSON.parse(event.clipboardData.getData('text/plain'))
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error
      return
    }
    if (!isDrawingClipboard(data)) return
    event.preventDefault()
    if (this.readOnly()) return statusMsg('This map is read-only')
    try {
      const ids = pasteRegions(this.store, data)
      this.cy.elements(':selected').unselect()
      ids.forEach((id) => this.cy.getElementById(id).select())
      statusMsg('Pasted drawing objects')
    } catch (error) {
      statusMsg(`Could not paste drawing objects: ${error.message}`)
    }
  }

  /** Provide a roving tab stop in browsers without native focusgroup. */
  connectToolbarKeys() {
    if ('focusGroup' in HTMLElement.prototype) return
    const buttons = [...this.toolbar.querySelectorAll('button')]
    buttons.forEach((button, index) => (button.tabIndex = index ? -1 : 0))
    this.toolbar.addEventListener('focusin', (event) => {
      if (buttons.includes(event.target)) {
        buttons.forEach((button) => (button.tabIndex = button === event.target ? 0 : -1))
      }
    })
    this.toolbar.addEventListener('keydown', (event) => {
      const index = buttons.indexOf(event.target)
      if (index < 0) return
      const next =
        event.key === 'Home'
          ? 0
          : event.key === 'End'
            ? buttons.length - 1
            : event.key === 'ArrowDown'
              ? (index + 1) % buttons.length
              : event.key === 'ArrowUp'
                ? (index + buttons.length - 1) % buttons.length
                : -1
      if (next < 0) return
      event.preventDefault()
      buttons[next].focus()
    })
  }

  /** Keep the toolbox within the map pane. @param {number} [x] Left. @param {number} [y] Top. */
  clampToolbox(
    x = this.box.getBoundingClientRect().left,
    y = this.box.getBoundingClientRect().top
  ) {
    const bounds = this.cy.container().getBoundingClientRect()
    this.box.style.setProperty(
      '--drawing-max-height',
      `${Math.max(0, bounds.height - elem('drawing-handle').offsetHeight)}px`
    )
    this.box.style.setProperty(
      '--drawing-x',
      `${Math.max(bounds.left, Math.min(x, bounds.right - this.box.offsetWidth))}px`
    )
    this.box.style.setProperty(
      '--drawing-y',
      `${Math.max(bounds.top, Math.min(y, bounds.bottom - this.box.offsetHeight))}px`
    )
    this.positionOptions()
  }

  /** Make the toolbox movable with a pointer or keyboard. */
  connectHandle() {
    const handle = elem('drawing-handle')
    let offset
    let start
    let moved = false
    handle.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return
      const rect = this.box.getBoundingClientRect()
      offset = { x: event.clientX - rect.left, y: event.clientY - rect.top }
      start = { x: event.clientX, y: event.clientY }
      moved = false
      handle.setPointerCapture(event.pointerId)
    })
    handle.addEventListener('pointermove', (event) => {
      if (!handle.hasPointerCapture(event.pointerId)) return
      if (!moved && Math.hypot(event.clientX - start.x, event.clientY - start.y) < 4) return
      moved = true
      handle.classList.add('dragging')
      this.clampToolbox(event.clientX - offset.x, event.clientY - offset.y)
    })
    handle.addEventListener('lostpointercapture', () => {
      handle.classList.remove('dragging')
    })
    handle.addEventListener('click', (event) => {
      if (event.detail && moved) return
      this.placingToolbox = !this.placingToolbox
      statusMsg(this.placingToolbox ? 'Click where you want the drawing toolbox' : 'Move cancelled')
    })
    this.onToolboxPlace = (event) => {
      if (!this.placingToolbox || this.box.contains(event.target) || event.button !== 0) return
      event.preventDefault()
      event.stopPropagation()
      this.placingToolbox = false
      this.clampToolbox(event.clientX, event.clientY)
    }
    document.addEventListener('pointerdown', this.onToolboxPlace, true)
    handle.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && this.placingToolbox) {
        event.preventDefault()
        event.stopPropagation()
        this.placingToolbox = false
        statusMsg('Move cancelled')
        return
      }
      const delta = {
        ArrowLeft: [-15, 0],
        ArrowRight: [15, 0],
        ArrowUp: [0, -15],
        ArrowDown: [0, 15],
      }[event.key]
      if (!delta) return
      event.preventDefault()
      const rect = this.box.getBoundingClientRect()
      this.clampToolbox(rect.left + delta[0], rect.top + delta[1])
    })
    this.onWindowResize = () => this.active && this.clampToolbox()
    window.addEventListener('resize', this.onWindowResize)
    this.toolboxObserver = new ResizeObserver(() => {
      if (this.active) this.clampToolbox()
    })
    this.toolboxObserver.observe(this.cy.container())
  }

  /**
   * Remove document/window listeners, observers and child controllers.
   * @returns {void}
   */
  destroy() {
    this.setActive(false)
    elem('drawing').removeEventListener('change', this.onDrawingToggle)
    this.toolbar.removeEventListener('click', this.onToolbarClick)
    elem('drawing-image').removeEventListener('change', this.onImageChange)
    document.removeEventListener('keydown', this.onDocumentKey)
    document.removeEventListener('copy', this.onDocumentCopy)
    document.removeEventListener('paste', this.onDocumentPaste)
    document.removeEventListener('pointerdown', this.onOrderMenuOutside)
    document.removeEventListener('pointerdown', this.onToolboxPlace, true)
    window.removeEventListener('resize', this.onWindowResize)
    this.toolboxObserver?.disconnect()
    this.toolboxObserver = null
    this.resize.destroy()
  }
}
