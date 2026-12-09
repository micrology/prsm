/*********************************************************************************************

PRSM Participatory System Mapper

Copyright (c) [2022] Nigel Gilbert email: prsm@prsm.uk
This software is licenced under the PolyForm Noncommercial License 1.0.0
<https://polyformproject.org/licenses/noncommercial/1.0.0>
See the file LICENSE.md for details.

Displays and edits factor and link notes.
********************************************************************************************/

import Quill from 'quill'
import 'quill/dist/quill.snow.css'
import { alertMsg, dragElement, elem, listen, timeAndDate } from '../shared/utils.js'
import { secureQuill, sanitizeNoteContents } from '../shared/quill-safe.js'
import { hasNote } from './badges.js'
import { generateElementNote, runAI } from './ai.js'

secureQuill(Quill)

const TOOLBAR = [
  'bold',
  'italic',
  'underline',
  'link',
  { list: 'ordered' },
  { list: 'bullet' },
  { indent: '-1' },
  { indent: '+1' },
]
const MIN_WIDTH = 150
const MIN_HEIGHT = 200

/** The ids of the parts of the panel that shows a factor, and of the one that shows a link */
const PARTS = {
  nodes: {
    panel: 'nodeNotePanel',
    header: 'nodeNoteHeader',
    label: 'nodeLabel',
    body: 'node-notes',
    prefix: 'node',
  },
  edges: {
    panel: 'edgeNotePanel',
    header: 'edgeNoteHeader',
    label: 'edgeLabel',
    body: 'edge-notes',
    prefix: 'edge',
  },
}

/**
 * Make a panel resizeable by dragging its two corner handles
 * @param {HTMLElement} panel
 * @returns {void}
 */
function makeResizeable(panel) {
  grabHandle(panel.querySelector('.corner-handle'), panel, (box, dx, dy) => ({
    width: box.width + dx,
    height: box.height + dy,
  }))
  grabHandle(panel.querySelector('.corner-handle-top-left'), panel, (box, dx, dy) => ({
    width: box.width - dx,
    height: box.height - dy,
    left: box.left + dx,
    top: box.top + dy,
  }))
}

/**
 * Connect a resize handle to a panel.
 * @param {HTMLElement} handle
 * @param {HTMLElement} panel
 * @param {function} resize given the starting box and the pointer movement, returns the new box
 * @returns {void}
 */
function grabHandle(handle, panel, resize) {
  let start = null
  handle.addEventListener('pointerdown', (e) => {
    const box = panel.getBoundingClientRect()
    const parent = panel.offsetParent.getBoundingClientRect()
    start = {
      x: e.clientX,
      y: e.clientY,
      box: {
        width: box.width,
        height: box.height,
        left: box.left - parent.left,
        top: box.top - parent.top,
      },
    }
    handle.setPointerCapture(e.pointerId)
  })
  handle.addEventListener('pointermove', (e) => {
    if (start) applyBox(panel, resize(start.box, e.clientX - start.x, e.clientY - start.y))
  })
  handle.addEventListener('pointerup', () => (start = null))
}

/**
 * Apply a panel's resized dimensions and optional position.
 * @param {HTMLElement} panel
 * @param {{width:number,height:number,left?:number,top?:number}} box
 * @returns {void}
 */
function applyBox(panel, box) {
  if (box.width < MIN_WIDTH || box.height < MIN_HEIGHT) return
  panel.style.width = `${box.width}px`
  panel.style.height = `${box.height}px`
  if (box.left !== undefined) panel.style.left = `${box.left}px`
  if (box.top !== undefined) panel.style.top = `${box.top}px`
}

/**
 * The panel that shows, and lets the user edit, the Notes of the selected factor or link.
 * It appears when exactly one factor or link is selected and Show notes is on.
 */
export class NotesPanel {
  /**
   * Connect note panels to the graph selection and shared map.
   * @param {object} app
   * @param {import('../graph/store.js').MapStore} app.store
   * @param {cytoscape.Core} app.cy
   * @param {object} app.ai AI service configuration.
   */
  constructor({ store, cy, ai }) {
    this.store = store
    this.cy = cy
    this.ai = ai
    this.shown = null
    this.pending = false
    this.editors = {}
    this.windowName = `prsm4Notes-${crypto.randomUUID()}`
    for (const [kind, parts] of Object.entries(PARTS)) this.setUpPanel(kind, parts)
    listen('pin', 'click', () => this.togglePin())
    listen('newNodeWindow', 'click', () => this.openWindow())
    listen('newEdgeWindow', 'click', () => this.openWindow())
    for (const [kind, id] of [
      ['nodes', 'sparklesNode'],
      ['edges', 'sparklesEdge'],
    ]) {
      const button = elem(id)
      button.hidden = !ai.enabled
      listen(id, 'click', () => {
        if (this.shown?.kind !== kind) return
        const target = this.shown.id
        runAI(button, () =>
          generateElementNote({
            store,
            kind,
            id: target,
            noteText: this.editors[kind].getText(),
            baseUrl: ai.baseUrl,
            room: ai.room,
            isReadOnly: ai.isReadOnly,
          })
        )
      })
    }
    window.addEventListener('message', (event) => this.windowMessage(event))
    window.addEventListener('beforeunload', () => this.noteWindow?.close())
    cy.on('select unselect remove', () => this.requestRefresh())
    store.doc.on('afterTransaction', (tr) => this.onChange(tr))
    this.refresh()
  }

  /**
   * Set up dragging, resizing and editing for a note panel.
   * @param {'nodes'|'edges'} kind
   * @param {object} parts ids of the elements that make up the panel
   * @returns {void}
   */
  setUpPanel(kind, parts) {
    const panel = elem(parts.panel)
    dragElement(panel, elem(parts.header))
    makeResizeable(panel)
    const editor = new Quill(`#${parts.body}`, {
      modules: { toolbar: TOOLBAR },
      placeholder: 'Notes',
      theme: 'snow',
    })
    editor.on('text-change', (delta, old, source) => source === 'user' && this.saveNote(kind))
    this.editors[kind] = editor
  }

  /**
   * Allow notes to be read without allowing changes in a view-only map.
   * @param {boolean} readOnly Whether editing is disabled.
   * @returns {void}
   */
  setReadOnly(readOnly) {
    for (const editor of Object.values(this.editors)) {
      editor.enable(!readOnly)
      editor.getModule('toolbar').container.hidden = readOnly
    }
    elem('pin').hidden = readOnly
    elem('sparklesNode').hidden = readOnly || !this.ai.enabled
    elem('sparklesEdge').hidden = readOnly || !this.ai.enabled
    this.sendWindowState()
  }

  /**
   * Check whether notes are enabled in the shared settings.
   * @returns {boolean} Whether notes are to be shown.
   */
  get enabled() {
    return this.store.meta.get('settings')?.showNotes ?? true
  }

  /**
   * Coalesce panel refreshes into a microtask.
   * @returns {void}
   */
  requestRefresh() {
    if (this.pending) return
    this.pending = true
    queueMicrotask(() => {
      this.pending = false
      this.refresh()
    })
  }

  /**
   * Show the panel for one selected factor or link, or hide it.
   * @returns {void}
   */
  refresh() {
    const selected = this.cy.elements(':selected').not('.meta, .region')
    if (!this.enabled || selected.length !== 1) return this.hide()
    const ele = selected[0]
    const kind = ele.isNode() ? 'nodes' : 'edges'
    if (this.shown?.id === ele.id()) return this.showDetails(kind, ele.id())
    this.hide()
    this.shown = { kind, id: ele.id() }
    this.showDetails(kind, ele.id())
    this.editors[kind].setContents(this.contentsOf(kind, ele.id()), 'silent')
    elem(PARTS[kind].panel).classList.remove('hide')
  }

  /**
   * Hide the current note panel and clear its selection.
   * @returns {void}
   */
  hide() {
    if (!this.shown) return
    this.noteWindow?.close()
    this.noteWindow = null
    elem(PARTS[this.shown.kind].panel).classList.add('hide')
    document.getSelection().removeAllRanges()
    this.shown = null
  }

  /**
   * Get a factor or link note as a Quill delta.
   * @param {'nodes'|'edges'} kind
   * @param {string} id
   * @returns {object} the note of the factor or link as a Quill delta
   */
  contentsOf(kind, id) {
    const note = this.store[kind].get(id)?.note
    if (note instanceof Object) return sanitizeNoteContents(note)
    return { ops: [{ insert: `${note ?? ''}\n` }] }
  }

  /**
   * Fill in the label, the creation and modification details and the pin
   * @param {'nodes'|'edges'} kind
   * @param {string} id
   * @returns {void}
   */
  showDetails(kind, id) {
    const rec = this.store[kind].get(id)
    if (!rec) return
    const { label, prefix } = PARTS[kind]
    elem(label).textContent = this.labelOf(kind, rec)
    this.showStamp(`${prefix}Creation`, `${prefix}Created`, rec.created)
    this.showStamp(`${prefix}Modification`, `${prefix}Modified`, rec.modified)
    if (kind === 'nodes') this.showPin(Boolean(rec.locked))
  }

  /**
   * Describe the selected factor or link for its notes heading.
   * @param {'nodes'|'edges'} kind Record kind.
   * @param {object} rec Factor or link record.
   * @returns {string} Single-line heading.
   */
  labelOf(kind, rec) {
    const label = (rec.label ?? '').replace(/\s+/g, ' ').trim()
    if (kind === 'nodes' || label) return label
    const source = this.store.nodes.get(rec.source)?.label?.replace(/\s+/g, ' ').trim()
    const target = this.store.nodes.get(rec.target)?.label?.replace(/\s+/g, ' ').trim()
    return `Link from ${source || 'Unnamed factor'} to ${target || 'Unnamed factor'}`
  }

  /**
   * Show or hide a creation or modification stamp.
   * @param {string} rowId
   * @param {string} textId
   * @param {{time:number,user:string}|number|undefined} stamp
   * @returns {void}
   */
  showStamp(rowId, textId, stamp) {
    const time = typeof stamp === 'number' ? stamp : stamp?.time
    const valid = Number.isFinite(time)
    elem(rowId).classList.toggle('gone', !valid)
    if (valid) {
      const user = typeof stamp === 'object' && stamp.user ? ` by ${stamp.user}` : ''
      elem(textId).textContent = `${timeAndDate(time)}${user}`
    }
  }

  /**
   * Update the factor pin control.
   * @param {boolean} pinned
   * @returns {void}
   */
  showPin(pinned) {
    elem('fixed').classList.toggle('gone', !pinned)
    elem('unfixed').classList.toggle('gone', pinned)
  }

  /**
   * Toggle the selected factor's locked state.
   * @returns {void}
   */
  togglePin() {
    if (this.shown?.kind !== 'nodes') return
    const locked = this.store.nodes.get(this.shown.id)?.locked
    this.store.update('nodes', this.shown.id, { locked: locked ? undefined : true })
  }

  /**
   * Save the displayed editor contents to the selected record.
   * @param {'nodes'|'edges'} kind
   * @returns {void}
   */
  saveNote(kind) {
    if (this.shown?.kind !== kind) return
    const note = sanitizeNoteContents({ ops: this.editors[kind].getContents().ops })
    this.store.update(kind, this.shown.id, { note: hasNote(note) ? note : undefined })
  }

  /**
   * Keep the panel up to date with changes made by other users, by undo, or by the switch
   * @param {import('yjs').Transaction} tr
   * @returns {void}
   */
  onChange(tr) {
    if (tr.changed.has(this.store.meta)) this.refresh()
    if (!this.shown) return
    const { kind, id } = this.shown
    const rec = this.store[kind].get(id)
    if (!rec) return this.refresh()
    const recordChanged = tr.changed.get(this.store[kind])?.has(id)
    const changedNodes = tr.changed.get(this.store.nodes)
    const endpointChanged =
      kind === 'edges' && (changedNodes?.has(rec.source) || changedNodes?.has(rec.target))
    if (!recordChanged && !endpointChanged) return
    this.showDetails(kind, id)
    if (recordChanged) this.syncContents(kind, id)
    if (!this.receivingWindowEdit) this.sendWindowState()
  }

  /**
   * Open the larger notes editor for the current selection.
   * @returns {void}
   */
  openWindow() {
    if (!this.shown) return
    if (this.noteWindow && !this.noteWindow.closed) {
      this.noteWindow.focus()
      return
    }
    this.noteWindow = window.open('note4.html', this.windowName, 'width=700,height=600')
    if (!this.noteWindow) alertMsg('Could not open notes. Please allow pop-ups for PRSM.', 'error')
  }

  /**
   * Send the selected note to its larger editor.
   * @param {number} [sequence] Edit sequence being acknowledged.
   * @returns {void}
   */
  sendWindowState(sequence) {
    if (!this.shown || !this.noteWindow || this.noteWindow.closed) return
    const { kind, id } = this.shown
    const rec = this.store[kind].get(id)
    if (!rec) return
    this.noteWindow.postMessage(
      {
        type: 'prsm4-note-state',
        note: this.contentsOf(kind, id),
        label: this.labelOf(kind, rec) || 'Notes',
        readOnly: Boolean(this.store.meta.get('viewOnly')),
        sequence,
      },
      location.origin
    )
  }

  /**
   * Receive edits only from the notes window belonging to this map.
   * @param {MessageEvent} event Window message.
   * @returns {void}
   */
  windowMessage(event) {
    if (event.origin !== location.origin || event.source !== this.noteWindow || !this.shown) return
    if (event.data?.type === 'prsm4-note-ready') return this.sendWindowState()
    if (event.data?.type !== 'prsm4-note-edit' || this.store.meta.get('viewOnly')) return
    const note = sanitizeNoteContents(event.data.note)
    if (!note || !Array.isArray(note.ops) || !Number.isSafeInteger(event.data.sequence)) return
    this.receivingWindowEdit = true
    try {
      this.store.update(this.shown.kind, this.shown.id, { note: hasNote(note) ? note : undefined })
    } finally {
      this.receivingWindowEdit = false
    }
    this.sendWindowState(event.data.sequence)
  }

  /**
   * Replace the text in the editor if the stored note is not what it shows
   * @param {'nodes'|'edges'} kind
   * @param {string} id
   * @returns {void}
   */
  syncContents(kind, id) {
    const editor = this.editors[kind]
    const stored = this.contentsOf(kind, id)
    const shown = editor.getContents().ops
    if (JSON.stringify(stored.ops) === JSON.stringify(shown)) return
    if (!hasNote(stored) && !hasNote({ ops: shown })) return
    editor.setContents(stored, 'silent')
  }
}
