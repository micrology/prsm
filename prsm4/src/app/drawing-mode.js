/*********************************************************************************************
PRSM Participatory System Mapper

Copyright (c) [2022] Nigel Gilbert email: prsm@prsm.uk
This software is licenced under the PolyForm Noncommercial License 1.0.0
<https://polyformproject.org/licenses/noncommercial/1.0.0>
See the file LICENSE.md for details.

Controls the background drawing layer.
********************************************************************************************/
import { elem, statusMsg } from '../shared/utils.js'
import { regionElement } from '../graph/region-element.js'
import { regionFromDrag } from '../graph/region-geometry.js'
import { regionFill } from '../graph/regions-model.js'
import { colorWell } from '../graph/colorwell.js'
import { copyRegions, isDrawingClipboard, pasteRegions } from '../graph/regions-clipboard.js'
import { DrawingMove } from './drawing-move.js'
import { DrawingResize } from './drawing-resize.js'

const INITIAL_OPTIONS = {
  stroke: '#000000',
  strokeWidth: 2,
  fill: '#b8d8ef',
  rounded: false,
  strokeDashed: false,
  axisLocked: false,
  fontSize: 32,
}

/**
 * Draw and edit shared background regions.
 */
export class DrawingMode {
  /**
   * Connect the drawing layer to the map and its controls.
   * @param {object} app Application dependencies.
   */
  constructor({ cy, store, editor, binding, readOnly }) {
    this.cy = cy
    this.store = store
    this.editor = editor
    this.binding = binding
    this.readOnly = readOnly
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
    elem('drawing').addEventListener('change', (event) => this.setActive(event.target.checked))
    this.toolbar.addEventListener('click', (event) => {
      const button = event.target.closest('button')
      if (!button || !this.active || this.readOnly()) return
      if (button.dataset.drawingTool) this.setTool(button.dataset.drawingTool)
      else this.action(button.dataset.drawingAction)
    })
    elem('drawing-image').addEventListener('change', (event) => this.loadImage(event.target))
    document.addEventListener('keydown', (event) => this.onKey(event))
    document.addEventListener('copy', (event) => this.onCopy(event))
    document.addEventListener('paste', (event) => this.onPaste(event))
  }

  /** Connect map gestures to drawing operations. */
  connectGraph() {
    this.cy.on('add', 'node, edge', (event) => {
      if (this.active && !event.target.hasClass('region')) event.target.style('events', 'no')
    })
    this.cy.on('tapstart', (event) => this.beginGesture(event))
    this.cy.on('tapdrag', (event) => this.previewGesture(event))
    this.cy.on('tapend', (event) => this.finishGesture(event))
    this.cy.on('select', 'node.region', () => this.showSelectedOptions())
    this.store.regions.observe((event) => {
      if (this.selectedIds().some((id) => event.keysChanged.has(id))) this.showSelectedOptions()
    })
    this.cy.on('dbltap', 'node.region', (event) => {
      if (this.active && this.store.regions.get(event.target.id())?.kind === 'text') {
        this.editText(event.target.id())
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
    document.addEventListener('pointerdown', (event) => {
      if (!menu.contains(event.target)) menu.hidden = true
    })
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
    elem('drawing-order-menu').hidden = true
    if (!value) {
      this.move.cancel()
      this.resize.cancel()
      this.placingToolbox = false
      this.cancelCreation()
      this.box.querySelector('details').open = false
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
    elem('addNode').disabled = value
    elem('addLink').disabled = value
    elem('deleteNode').disabled = value
    if (value) this.clampToolbox()
    this.resize.schedule()
  }

  /**
   * Select or deselect a creation tool.
   * @param {string} tool Tool name.
   * @returns {void}
   */
  setTool(tool) {
    this.resize.cancel()
    this.cancelCreation()
    this.tool = this.tool === tool ? '' : tool
    this.toolbar.querySelectorAll('[data-drawing-tool]').forEach((button) => {
      button.setAttribute('aria-pressed', String(button.dataset.drawingTool === this.tool))
    })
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
    if (action === 'image') return elem('drawing-image').click()
    if (action === 'undo') return this.store.undo()
    if (action === 'redo') return this.store.redo()
    if (action === 'delete') return this.store.removeRegions(ids)
    if (action !== 'group') return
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
    if (this.tool === 'text') {
      const record = {
        kind: 'text',
        x: event.position.x,
        y: event.position.y,
        text: 'Text',
        fontSize: this.options.fontSize,
        fontFamily: 'Oxygen',
        fill: this.options.stroke,
        rotation: 0,
        zIndex: this.nextZIndex(),
      }
      this.setTool('')
      this.editText(null, record)
      return
    }
    this.start = { ...event.position }
    this.previousPanning = this.cy.userPanningEnabled()
    this.cy.userPanningEnabled(false)
  }

  /** Preview a dragged shape. @param {object} event Cytoscape event. */
  previewGesture(event) {
    if (!this.start) return
    const record = regionFromDrag(
      this.tool,
      this.start,
      event.position,
      this.options,
      this.nextZIndex()
    )
    this.preview?.remove()
    this.preview = null
    if (!record) return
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
      this.tool,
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
    const id = this.store.addRegion(record)
    this.setTool('')
    queueMicrotask(() => {
      if (!this.active) return
      this.cy.elements(':selected').unselect()
      this.cy.getElementById(id).select()
    })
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
    ]) {
      elem(id).addEventListener('change', (event) => {
        const input = event.target
        if (input.type === 'number' && !input.checkValidity()) {
          statusMsg('Enter a valid drawing option')
          return
        }

        this.setOption(key, input.type === 'checkbox' ? input.checked : Number(input.value))
      })
    }
    for (const [id, key] of [
      ['drawing-stroke', 'stroke'],
      ['drawing-fill', 'fill'],
    ]) {
      elem(id).append(
        colorWell(this.options[key], { onCommit: (color) => this.setOption(key, color) })
      )
    }
  }

  /** Show the selected object's options without changing it. */
  showSelectedOptions() {
    const ids = this.selectedIds()
    if (ids.length !== 1) return
    const rec = this.store.regions.get(ids[0])
    if (!rec) return
    const fields = [
      ['drawing-width', 'strokeWidth'],
      ['drawing-font-size', 'fontSize'],
      ['drawing-dashed', 'strokeDashed'],
      ['drawing-axis', 'axisLocked'],
    ]
    for (const [id, key] of fields) {
      if (rec[key] === undefined) continue
      this.options[key] = rec[key]
      const input = elem(id)
      if (input.type === 'checkbox') input.checked = rec[key]
      else input.value = rec[key]
    }
    if (rec.kind === 'rect') {
      this.options.rounded = Boolean(rec.cornerRadius)
      elem('drawing-rounded').checked = this.options.rounded
    }
    for (const [id, key, value] of [
      ['drawing-stroke', 'stroke', rec.kind === 'text' ? rec.fill : rec.stroke],
      ['drawing-fill', 'fill', rec.kind === 'text' ? null : rec.fill],
    ]) {
      if (!value) continue
      this.options[key] = value
      elem(id).firstElementChild.style.backgroundColor = value
    }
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
    let patch
    if (key === 'stroke' && rec.kind === 'text') patch = { fill: value }
    else if (key === 'fill' && ['rect', 'ellipse'].includes(rec.kind)) {
      patch = { fill: regionFill(value) }
    } else if (key === 'rounded' && rec.kind === 'rect') patch = { cornerRadius: value ? 10 : 0 }
    else if (
      ['stroke', 'strokeWidth'].includes(key) &&
      ['rect', 'ellipse', 'line'].includes(rec.kind)
    ) {
      patch = { [key]: value }
    } else if (['strokeDashed', 'axisLocked'].includes(key) && rec.kind === 'line') {
      patch = { [key]: value }
    } else if (key === 'fontSize' && rec.kind === 'text') {
      patch = { fontSize: value, width: undefined, height: undefined }
    }
    if (patch) this.store.updateRegion(ids[0], patch)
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
    const dialog = document.createElement('dialog')
    dialog.className = 'drawing-text-editor'
    dialog.setAttribute('aria-label', 'Edit drawing text')
    const input = document.createElement('textarea')
    input.setAttribute('aria-label', 'Drawing text')
    input.value = rec.text
    dialog.append(input)
    document.body.append(dialog)
    let committed = false
    const commit = () => {
      if (committed) return
      committed = true
      if (!this.readOnly()) {
        if (!id && input.value.trim()) {
          const created = this.store.addRegion({ ...rec, text: input.value })
          queueMicrotask(() => {
            if (!this.active || !this.store.regions.has(created)) return
            this.cy.elements(':selected').unselect()
            this.cy.getElementById(created).select()
          })
        } else if (id && this.store.regions.has(id)) {
          if (!input.value.trim()) this.store.removeRegions([id])
          else if (input.value !== rec.text) {
            this.store.updateRegion(id, { text: input.value, width: undefined, height: undefined })
          }
        }
      }
      dialog.close()
      dialog.remove()
      this.closeText = null
    }
    this.closeText = commit
    input.addEventListener('blur', commit)
    input.addEventListener('keydown', (event) => {
      event.stopPropagation()
      if (event.key === 'Escape') commit()
    })
    dialog.show()
    input.focus()
    input.select()
  }

  /** Read an image and insert it in the current viewport. @param {HTMLInputElement} input Picker. */
  async loadImage(input) {
    const file = input.files[0]
    input.value = ''
    if (!file || !this.active || this.readOnly()) return
    if (!['image/png', 'image/jpeg', 'image/gif'].includes(file.type)) {
      statusMsg('Choose a PNG, JPEG or GIF image')
      return
    }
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

  /** Keep the toolbox within the viewport. @param {number} [x] Left. @param {number} [y] Top. */
  clampToolbox(
    x = this.box.getBoundingClientRect().left,
    y = this.box.getBoundingClientRect().top
  ) {
    this.box.style.setProperty(
      '--drawing-x',
      `${Math.max(0, Math.min(x, innerWidth - this.box.offsetWidth))}px`
    )
    this.box.style.setProperty(
      '--drawing-y',
      `${Math.max(0, Math.min(y, innerHeight - this.box.offsetHeight))}px`
    )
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
      elem('drawing-move-status').textContent = 'Drawing toolbox moved'
    })
    handle.addEventListener('click', (event) => {
      if (event.detail && moved) return
      this.placingToolbox = !this.placingToolbox
      statusMsg(this.placingToolbox ? 'Click where you want the drawing toolbox' : 'Move cancelled')
    })
    document.addEventListener(
      'pointerdown',
      (event) => {
        if (!this.placingToolbox || this.box.contains(event.target) || event.button !== 0) return
        event.preventDefault()
        event.stopPropagation()
        this.placingToolbox = false
        this.clampToolbox(event.clientX, event.clientY)
        elem('drawing-move-status').textContent = 'Drawing toolbox moved'
      },
      true
    )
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
      elem('drawing-move-status').textContent = 'Drawing toolbox moved'
    })
    window.addEventListener('resize', () => this.active && this.clampToolbox())
  }
}
