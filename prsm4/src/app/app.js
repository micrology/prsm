/*********************************************************************************************

PRSM Participatory System Mapper

Copyright (c) [2022] Nigel Gilbert email: prsm@prsm.uk
This software is licenced under the PolyForm Noncommercial License 1.0.0
<https://polyformproject.org/licenses/noncommercial/1.0.0>
See the file LICENSE.md for details.

Starts the PRSM 4 map editor and connects its features.
********************************************************************************************/

import cytoscape from 'cytoscape'
import { WebsocketProvider } from 'y-websocket'
import { createDefaultMap } from '../graph/defaults.js'
import { MapStore } from '../graph/store.js'
import { bindGraph } from '../graph/binding.js'
import { bindRegions } from '../graph/regions-binding.js'
import { Editor } from '../graph/editing.js'
import { bindClipboard } from '../graph/clipboard.js'
import {
  alertMsg,
  bindAlertDismissal,
  dragElement,
  elem,
  listen,
  setAlertDuration,
  statusMsg,
} from '../shared/utils.js'
import { docName, ensureRoom, roomFromUrl, serverUrl } from './room.js'
import { openPortal, portalWindowName } from './portal-navigation.js'
import { loadUser } from './user.js'
import { Toolbar } from './toolbar.js'
import { bindFileDrop, refuseStrayFiles } from './file-drop.js'
import { bindZoomControl, fitMap } from './zoom.js'
import { StyleEditor } from '../graph/styleeditor.js'
import { Palette } from './palette.js'
import { SidePanel, createColorPicker } from './sidepanel.js'
import { NetworkSettings } from './netsettings.js'
import { DrawingMode } from './drawing-mode.js'
import '../graph/editors.css'
import { useColorPicker } from '../graph/colorwell.js'
import { Collaboration } from './collab.js'
import { History } from './history.js'
import { Badges } from './badges.js'
import { NotesPanel } from './notes.js'
import { Search } from './search.js'
import { Analysis } from './analysis.js'
import { Legend } from './legend.js'
import { Minimap } from './minimap.js'
import { Share } from './share.js'
import { Rooms } from './rooms.js'
import { Tutorial } from './tutorial.js'
import { bindSelectionStatus } from './selection-status.js'
import { Overview } from './overview.js'
import { Magnifier } from './magnifier.js'
import { readMapFile, writeMapFile } from './map-file.js'
import { readLegacyRoom, roomHasData } from './legacy-room.js'
import { mergeMap, readMergeRoom } from './merge.js'
import { readGraphXml, writeGraphXml } from './graph-xml.js'
import { readGml, writeGml } from './gml.js'
import { readGraphviz, writeGraphviz } from './graphviz.js'
import { exportImage } from './image-export.js'
import { exportNotes } from './notes-export.js'
import { helpServiceOrigin, openAIAsstDialog } from './aiasst.js'
import { features, version as VERSION } from '../../package.json'
import { saveAs } from 'file-saver'
import { showWhatsNew } from './whatsnew.js'

const LOADING_DELAY_MS = 500
const NO_SERVER_DELAY_MS = 8000

/**
 * PRSM 4: a Cytoscape map, shared through a Yjs server.
 * Nothing here is global: the pieces of the app are given the store and the graph they need.
 */
class App {
  /** Initialize the map, collaboration and user interface for the current room. */
  constructor() {
    setAlertDuration(15000)
    bindAlertDismissal()
    const url = new URL(document.location)
    this.room = ensureRoom(url, window.history)
    for (const id of ['buttons', 'net-pane', 'panel', 'nodeNotePanel', 'edgeNotePanel']) {
      elem(id).inert = true
    }
    this.store = new MapStore(undefined, VERSION)
    this.cy = this.createGraph()
    bindSelectionStatus(this.cy, statusMsg)
    this.unbindClipboard = bindClipboard(
      this.cy,
      this.store,
      alertMsg,
      () => !this.ready || Boolean(this.store.meta.get('viewOnly')) || Boolean(this.drawing?.active)
    )
    this.magnifier = new Magnifier(this.cy)
    this.server = serverUrl(url)
    window.name = portalWindowName(this.server, this.room)
    this.provider = new WebsocketProvider(this.server, docName(this.room), this.store.doc)
    this.user = loadUser(this.provider.awareness.clientID)
    this.provider.awareness.setLocalState({ user: this.user })
    this.store.userName = this.user.name
    this.editor = new Editor(this.cy, this.store, {
      /**
       * Get the style for new factors.
       * @returns {string} Last chosen factor style.
       */
      defaultNodeStyle: () => this.palette.lastStyle('node'),
      /**
       * Get the style for new links.
       * @returns {string} Last chosen link style.
       */
      defaultEdgeStyle: () => this.palette.lastStyle('edge'),
      /**
       * Reflect the editing mode in the toolbar.
       * @param {string} mode New editing mode.
       * @returns {void}
       */
      onMode: (mode) => this.toolbar.showMode(mode),
      /**
       * Share where a factor is being added.
       * @param {object|null} pos Map position, or null when finished.
       * @returns {void}
       */
      onAddingFactor: (pos) => this.collab?.setAddingFactor(pos),
      onMessage: statusMsg,
      onError: (message) => alertMsg(message, 'error'),
      /**
       * Check whether portal navigation is available.
       * @returns {boolean} Whether a portal can be followed.
       */
      canOpenPortal: () => this.ready && !this.drawing?.active,
      /**
       * Open a portal on the same collaboration server.
       * @param {string} room Destination room.
       * @returns {void}
       */
      onOpenPortal: (room) => {
        if (!openPortal(window, this.server, room)) {
          alertMsg('Could not open the portal. Please allow pop-ups for PRSM.', 'error')
        }
      },
      /**
       * Check whether the current map is unavailable for editing.
       * @returns {boolean} Whether editing is disabled.
       */
      isReadOnly: () =>
        !this.ready || Boolean(this.store.meta.get('viewOnly')) || Boolean(this.drawing?.active),
    })
    this.toolbar = new Toolbar({
      store: this.store,
      editor: this.editor,
      cy: this.cy,
      /**
       * Open the browser's file chooser.
       * @returns {void}
       */
      onOpenFile: () => elem('fileInput').click(),
    })
    bindZoomControl(this.cy)
    this.createSidePanel()
    this.drawing = new DrawingMode({
      cy: this.cy,
      store: this.store,
      editor: this.editor,
      binding: this.regionBinding,
      readOnly: () => !this.ready || Boolean(this.store.meta.get('viewOnly')),
      onActiveChange: (active) => this.legend.setDrawingMode(active),
    })
    this.analysis = new Analysis({ store: this.store, cy: this.cy })
    this.legend = new Legend({ store: this.store, palette: this.palette })
    if (features.ai) {
      openAIAsstDialog({ room: this.room, legend: this.legend.box })
    } else {
      elem('ai-assistant-container').hidden = true
      elem('toggle-ai-assistant-btn').removeAttribute('data-step')
    }
    this.minimap = new Minimap(this.cy)
    this.badges = new Badges({ store: this.store, cy: this.cy, clientId: this.user.id })
    const ai = {
      enabled: features.ai,
      room: this.room,
      baseUrl: helpServiceOrigin(url),
      isReadOnly: () => !this.ready || Boolean(this.store.meta.get('viewOnly')),
    }
    this.notes = new NotesPanel({ store: this.store, cy: this.cy, ai })
    this.overview = new Overview(this.store, ai)
    this.search = new Search({ cy: this.cy })
    this.collab = new Collaboration({
      store: this.store,
      cy: this.cy,
      provider: this.provider,
      user: this.user,
    })
    this.history = new History({ store: this.store, room: this.room })
    this.share = new Share({ store: this.store, provider: this.provider })
    this.rooms = new Rooms({ store: this.store, room: this.room, server: serverUrl(url) })
    this.tutorial = new Tutorial({ user: this.user, collaboration: this.collab })
    this.bindTitle()
    this.store.meta.observe((event) => {
      if (this.ready && (event.keysChanged.has('viewOnly') || event.keysChanged.has('allowCopy'))) {
        this.applyViewOnly()
      }
    })
    const helpUrl = new URL('/doc/help4/doc_build/manual/Introduction.html', location.origin).href
    let helpWindow
    listen('help', 'click', () => {
      helpWindow = window.open(helpUrl, 'helpWindow')
    })
    window.addEventListener('message', (event) => {
      if (event.origin !== new URL(helpUrl).origin || event.source !== helpWindow) return
      if (event.data?.type === 'prsm-reset-tour') localStorage.setItem('doneIntro', 'false')
    })
    this.wireFileInput()
    listen('replaceMap', 'click', () => elem('fileInput').click())
    listen('mergeMap', 'click', () => {
      this.mergeRequest = (this.mergeRequest ?? 0) + 1
      elem('mergedRoom').value = ''
      elem('merge-error').textContent = ''
      elem('mergeDialog').showModal()
    })
    listen('mergeClose', 'click', () => elem('mergeDialog').close())
    listen('merge', 'click', () => this.mergeRoom())
    listen('saveFile', 'click', () => this.saveMap())
    listen('exportPRSM', 'click', () => this.saveMap())
    listen('exportExcel', 'click', () => this.saveSpreadsheet())
    listen('exportGraphML', 'click', () => this.saveGraphXml('graphml'))
    listen('exportGEXF', 'click', () => this.saveGraphXml('gexf'))
    listen('exportGML', 'click', () => this.saveGml())
    listen('exportDOT', 'click', () => this.saveGraphviz())
    listen('exportImage', 'click', () => this.saveImage())
    listen('exportNotes', 'click', () => this.saveNotes())
    this.waitForServer()
    elem('version').textContent = VERSION
    showWhatsNew(VERSION).catch((error) => {
      console.error("Unable to show What's New:", error)
      alertMsg("Unable to load What's New.", 'warn')
    })
  }

  /**
   * Create and bind an empty graph to the shared map.
   * @returns {cytoscape.Core} an empty graph, bound to the store
   */
  createGraph() {
    const cy = cytoscape({
      container: elem('net-pane'),
      layout: { name: 'preset' },
      wheelSensitivity: 0.3,
      selectionType: 'additive',
      minZoom: 0.02,
      maxZoom: 8,
    })
    this.unbindGraph = bindGraph(cy, this.store)
    this.regionBinding = bindRegions(
      cy,
      this.store,
      (message) => alertMsg(message, 'error'),
      statusMsg
    )
    return cy
  }

  /**
   * Tear down long-lived map bindings (for tests or future multi-map shells).
   * @returns {void}
   */
  destroy() {
    this.unbindClipboard?.()
    this.unbindGraph?.()
    this.regionBinding?.destroy()
    this.styleEditor?.detach()
    this.palette?.destroy()
    this.magnifier?.destroy()
    this.drawing?.destroy()
    this.editor?.destroy()
  }

  /**
   * Set up style, palette and network settings controls.
   * @returns {void}
   */
  createSidePanel() {
    this.sidePanel = new SidePanel()
    this.styleEditor = new StyleEditor(elem('styleEditorBody'), { single: true })
    this.cy.on('dbltap', (evt) => evt.target === this.cy && fitMap(this.cy))
    this.styleEditor.attach({ store: this.store, cy: this.cy })
    this.styleEditor.setView({ store: this.store, cy: this.cy })
    dragElement(elem('styleDialog'), elem('styleDialogBar'))
    listen('styleDialogClose', 'click', () => this.closeStyleDialog(true))
    listen('styleDialogSave', 'click', () => this.closeStyleDialog(false))
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && elem('styleDialog').open) this.closeStyleDialog(true)
    })
    this.palette = new Palette({
      store: this.store,
      cy: this.cy,
      /**
       * Open a style in the editor.
       * @param {string} id Style ID.
       * @returns {void}
       */
      onEditStyle: (id) => this.editStyle(id),
    })
    const colorPicker = createColorPicker()
    useColorPicker(colorPicker)
    this.networkSettings = new NetworkSettings({ store: this.store, cy: this.cy, colorPicker })
  }

  /**
   * Open a style for editing, remembering its original value.
   * @param {string} styleId the style to show in the style editor
   * @returns {void}
   */
  editStyle(styleId) {
    const dialog = elem('styleDialog')
    if (dialog.open) this.closeStyleDialog(false, false)
    this.styleBackup = { id: styleId, style: structuredClone(this.store.styles.get(styleId)) }
    this.history.beginStyleEdit(this.styleBackup)
    this.styleEditor.current = styleId
    this.styleEditor.render()
    elem('styleDialogTitle').textContent = `Edit style: ${this.styleBackup.style.name ?? styleId}`
    dialog.show()
  }

  /**
   * Close the style editor, optionally restoring its original value.
   * @param {boolean} revert true to put the style back as it was when the dialog was opened
   * @param {boolean} [recordSave] Whether this close was an explicit save.
   * @returns {void}
   */
  closeStyleDialog(revert, recordSave = true) {
    const backup = this.styleBackup
    this.styleBackup = null
    if (revert && backup) this.styleEditor.setStyle(backup.id, backup.style)
    if (backup) this.history.finishStyleEdit(!revert && recordSave)
    elem('styleDialog').close()
  }

  /**
   * Show the map when the server has synchronized the room.
   * @returns {void}
   */
  waitForServer() {
    this.noServerTimer = setTimeout(() => this.showNoServer(), NO_SERVER_DELAY_MS)
    this.loadingDelayTimer = setTimeout(
      () => elem('loading').classList.add('show'),
      LOADING_DELAY_MS
    )
    this.provider.once('sync', async () => {
      clearTimeout(this.noServerTimer)
      try {
        if (this.store.styles.size === 0) {
          if (roomHasData(this.store)) throw new Error('The PRSM 4 room contains an incomplete map')
          const legacy = await readLegacyRoom(this.server, this.room)
          if (this.store.styles.size === 0) {
            if (roomHasData(this.store)) {
              throw new Error('The PRSM 4 room contains an incomplete map')
            }
            if (legacy) {
              throw new Error('Automatic migration of this legacy room is not yet available')
            }
            this.initialiseNewMap()
          }
        }
        this.store.updateAppVersion()
      } catch (error) {
        clearTimeout(this.loadingDelayTimer)
        elem('loading').classList.remove('show')
        alertMsg(
          `Could not initialise this room: ${error.message}. Reload to retry.`,
          'error',
          true
        )
        return
      }
      clearTimeout(this.loadingDelayTimer)
      this.rooms.start()
      this.ready = true
      this.applyViewOnly()
      for (const id of ['buttons', 'net-pane', 'panel', 'nodeNotePanel', 'edgeNotePanel']) {
        elem(id).inert = false
      }
      elem('loading').classList.remove('show')
      elem('net-pane').classList.add('loaded')
      this.cy.resize()
      fitMap(this.cy)
      this.store.undoManager.clear()
      this.history.reset()
      const migrationWarnings = this.store.meta.get('legacyMigrationWarnings') ?? []
      const freehand = migrationWarnings.filter((warning) => /^Ignored \d+ freehand/.test(warning))
      const warnings = migrationWarnings.filter((warning) => !/^Ignored \d+ freehand/.test(warning))
      statusMsg(freehand.length ? freehand.join('; ') : `Connected to room ${this.room}`)
      if (warnings.length) alertMsg(warnings.join('; '), 'warn', true)
      if (!this.store.meta.get('viewOnly')) this.tutorial.startIfNeeded()
    })
  }

  /**
   * Set up the view-only interface from the shared map metadata.
   * @returns {void}
   */
  applyViewOnly() {
    const viewOnly = Boolean(this.store.meta.get('viewOnly'))
    if (viewOnly) this.drawing.setActive(false)
    document.body.classList.toggle('view-only', viewOnly)
    this.cy.autoungrabify(viewOnly)
    elem('maptitle').contentEditable = String(!viewOnly)
    elem('copy-map-button').classList.toggle(
      'view-copy-enabled',
      viewOnly && Boolean(this.store.meta.get('allowCopy'))
    )
    for (const id of [
      'addNode',
      'addLink',
      'undo',
      'redo',
      'deleteNode',
      'openFile',
      'panelToggle',
    ]) {
      elem(id).disabled = viewOnly
    }
    this.notes.setReadOnly(viewOnly)
    this.overview.setReadOnly(viewOnly)
  }

  /**
   * Show the connection warning if synchronization is delayed.
   * @returns {void}
   */
  showNoServer() {
    clearTimeout(this.loadingDelayTimer)
    elem('loading').classList.remove('show')
    elem('no-server').classList.add('show')
  }

  /**
   * Initialize an empty map with the standard styles in a new room.
   * @returns {void}
   */
  initialiseNewMap() {
    this.store.loadFile(createDefaultMap())
  }

  /**
   * Keep the editable map title in sync with the shared document.
   * @returns {void}
   */
  bindTitle() {
    const title = elem('maptitle')
    /**
     * Read the shared title or its default.
     * @returns {string} Map title.
     */
    const current = () => this.store.meta.get('title')?.trim() || ''
    /**
     * Format the browser tab title.
     * @returns {string} Tab title.
     */
    const tabTitle = () => (current() ? `PRSM | ${current()}` : 'PRSM 4')
    /**
     * Display the current shared title.
     * @returns {void}
     */
    const show = () => {
      title.textContent = current()
      title.classList.toggle('unsetmaptitle', !current())
      document.title = tabTitle()
    }
    let beforeEdit = ''
    title.addEventListener('focus', () => (beforeEdit = title.textContent))
    title.addEventListener('blur', () => {
      const value = title.textContent.replace(/\s+/g, ' ').trim()
      if (value !== beforeEdit && value !== current()) {
        this.store.transact(() => this.store.meta.set('title', value))
      }
      show()
    })
    title.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') title.textContent = beforeEdit
      if (event.key === 'Enter' || event.key === 'Escape') {
        event.preventDefault()
        title.blur()
      }
    })
    this.store.meta.observe((event) => {
      if (!event.keysChanged.has('title')) return
      document.title = tabTitle()
      if (document.activeElement !== title) show()
    })
    show()
  }

  /**
   * Open map files chosen with the file chooser or dropped on the map.
   * @returns {void}
   */
  wireFileInput() {
    listen('fileInput', 'change', async (e) => {
      const file = e.target.files[0]
      e.target.value = ''
      if (file) await this.openFile(file)
    })
    bindFileDrop(elem('net-pane'), {
      /**
       * Allow drops only when the Open button could be used.
       * @returns {boolean} Whether a dropped file may be opened.
       */
      canOpen: () => this.ready && !elem('openFile').disabled,
      onFile: (file) => (this.drawing.active ? this.drawing.dropFile(file) : this.openFile(file)),
    })
    refuseStrayFiles(window)
  }

  /**
   * Parse a map file according to its extension and report import errors.
   * @param {File} file File to open.
   * @returns {Promise<void>} Resolves after opening, cancelling or reporting an error.
   */
  async openFile(file) {
    try {
      const extension = file.name.split('.').pop().toLowerCase()
      if (extension === 'xlsx' || extension === 'xls') {
        const { readSpreadsheet } = await import('./spreadsheet.js')
        await this.openMap(readSpreadsheet(await file.arrayBuffer()))
      } else if (extension === 'csv') {
        const { readCSV } = await import('./spreadsheet.js')
        await this.openMap(readCSV(await file.text()))
      } else if (extension === 'graphml' || extension === 'gexf') {
        await this.openMap(readGraphXml(await file.text(), extension))
      } else if (extension === 'gml') {
        await this.openMap(readGml(await file.text()))
      } else if (extension === 'dot' || extension === 'gv') {
        await this.openMap(readGraphviz(await file.text()))
      } else if (extension === 'prsm') {
        await this.openText(await file.text())
      } else {
        throw new Error(`Unsupported file format: .${extension}`)
      }
    } catch (error) {
      alertMsg(`Could not open '${file.name}': ${error.message}`, 'error')
    }
  }

  /**
   * Download the map as a GML file.
   * @returns {void}
   */
  saveGml() {
    try {
      const title = (this.store.meta.get('title') || 'Untitled map').replace(/[\\/:*?"<>|]/g, '_')
      saveAs(new Blob([writeGml(this.store)], { type: 'text/plain;charset=utf-8' }), `${title}.gml`)
      alertMsg(
        'GML exports use plain-text notes and omit attributes, most styling, clusters and links to omitted factors.',
        'warn'
      )
    } catch (error) {
      alertMsg(`Could not export the graph: ${error.message}`, 'error')
    }
  }

  /**
   * Download a high-resolution PNG of the map.
   * @returns {Promise<void>} Resolves after export or error reporting.
   */
  async saveImage() {
    const button = elem('exportImage')
    if (button.disabled) return
    button.disabled = true
    try {
      statusMsg('Preparing high-resolution image...')
      const background = getComputedStyle(elem('net-pane')).backgroundColor
      const blob = await exportImage(this.cy, background, this.store)
      const title = (this.store.meta.get('title') || 'Untitled map').replace(/[\\/:*?"<>|]/g, '_')
      saveAs(blob, `${title}.png`)
      statusMsg('Image exported at 8192 × 8192 pixels')
    } catch (error) {
      statusMsg('Image export failed')
      alertMsg(`Could not export image: ${error.message}`, 'error')
    } finally {
      button.disabled = false
    }
  }

  /**
   * Download all map notes as a Word document.
   * @returns {Promise<void>} Resolves after export or error reporting.
   */
  async saveNotes() {
    const button = elem('exportNotes')
    if (button.disabled) return
    button.disabled = true
    try {
      const { blob, warnings } = await exportNotes(this.store)
      const title = (this.store.meta.get('title') || 'Untitled map').replace(/[\\/:*?"<>|]/g, '_')
      saveAs(blob, `${title}.docx`)
      if (warnings.length) alertMsg(warnings.join('; '), 'warn')
    } catch (error) {
      alertMsg(`Could not export notes: ${error.message}`, 'error')
    } finally {
      button.disabled = false
    }
  }

  /**
   * Download the map as a Graphviz DOT file.
   * @returns {void}
   */
  saveGraphviz() {
    try {
      const title = (this.store.meta.get('title') || 'Untitled map').replace(/[\\/:*?"<>|]/g, '_')
      saveAs(
        new Blob([writeGraphviz(this.store)], { type: 'text/vnd.graphviz;charset=utf-8' }),
        `${title}.gv`
      )
      alertMsg(
        'Graphviz exports use plain-text notes and omit attributes, most styling, clusters and links to omitted factors.',
        'warn'
      )
    } catch (error) {
      alertMsg(`Could not export the graph: ${error.message}`, 'error')
    }
  }

  /**
   * Download the map as a graph interchange XML file.
   * @param {'graphml'|'gexf'} format Export format.
   * @returns {void}
   */
  saveGraphXml(format) {
    try {
      const title = (this.store.meta.get('title') || 'Untitled map').replace(/[\\/:*?"<>|]/g, '_')
      saveAs(
        new Blob([writeGraphXml(this.store, format)], { type: 'application/xml;charset=utf-8' }),
        `${title}.${format}`
      )
      alertMsg(
        'Graph exports use plain-text notes and do not preserve all PRSM styling. Clusters and links to omitted factors are excluded.',
        'warn'
      )
    } catch (error) {
      alertMsg(`Could not export the graph: ${error.message}`, 'error')
    }
  }

  /**
   * Download factors and links as an Excel workbook.
   * @returns {Promise<void>}
   */
  async saveSpreadsheet() {
    try {
      const { writeSpreadsheet } = await import('./spreadsheet.js')
      const title = (this.store.meta.get('title') || 'Untitled map').replace(/[\\/:*?"<>|]/g, '_')
      const bytes = writeSpreadsheet(this.store)
      saveAs(
        new Blob([bytes], {
          type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        }),
        `${title}.xlsx`
      )
      alertMsg('Excel exports notes as plain text and does not preserve custom styles.', 'warn')
    } catch (error) {
      alertMsg(`Could not export the spreadsheet: ${error.message}`, 'error')
    }
  }

  /**
   * Download the current map in the native PRSM format.
   * @returns {void}
   */
  saveMap() {
    try {
      const title = (this.store.meta.get('title') || 'Untitled map').replace(/[\\/:*?"<>|]/g, '_')
      saveAs(
        new Blob([writeMapFile(this.store)], { type: 'text/plain;charset=utf-8' }),
        `${title}.prsm`
      )
    } catch (error) {
      alertMsg(`Could not save the map: ${error.message}`, 'error')
    }
  }

  /**
   * Merge a second PRSM 4 room into the current map.
   * @returns {Promise<void>} Resolves after merging or reporting an error.
   */
  async mergeRoom() {
    const button = elem('merge')
    const request = this.mergeRequest
    button.disabled = true
    elem('merge-error').textContent = ''
    try {
      const url = new URL(elem('mergedRoom').value.trim())
      if (roomFromUrl(url) === this.room && serverUrl(url) === serverUrl(new URL(location.href))) {
        throw new Error('Choose a different map')
      }
      const file = await readMergeRoom(url)
      if (!elem('mergeDialog').open || this.mergeRequest !== request) return
      const result = mergeMap(this.store, file)
      elem('mergeDialog').close()
      fitMap(this.cy)
      const message = `Merged ${result.addedNodes} factors, ${result.addedEdges} links and ${result.addedRegions} drawing objects; ${result.conflicts} renamed factor conflicts`
      alertMsg(
        result.warnings.length ? `${message}. ${result.warnings.join('; ')}` : message,
        result.warnings.length ? 'warn' : 'info',
        result.warnings.length > 0
      )
    } catch (error) {
      if (elem('mergeDialog').open && this.mergeRequest === request) {
        elem('merge-error').textContent = `Could not merge the map: ${error.message}`
      }
    } finally {
      button.disabled = false
    }
  }

  /**
   * Replace the map with a native or legacy PRSM file.
   * @param {string} text
   * @returns {Promise<void>} Resolves after opening or cancelling replacement.
   */
  async openText(text) {
    await this.openMap(readMapFile(text))
  }

  /**
   * Replace the current map after parsing and validating the imported file.
   * @param {object} result Parsed import.
   * @param {object} result.file Native map snapshot.
   * @param {string[]} result.warnings Import warnings to display.
   * @returns {Promise<void>} Resolves after replacement or cancellation.
   */
  async openMap({ file, warnings }) {
    if (
      (this.store.nodes.size || this.store.edges.size || this.store.regions.size) &&
      !confirm(
        'Opening this file will replace the current map for everyone in this room. Continue?'
      )
    ) {
      return
    }
    await document.fonts.load('14px Oxygen')
    delete file.meta.viewOnly
    delete file.meta.allowCopy
    this.legend.reset()
    this.store.loadFile(file, { replaceHistory: true })
    this.rooms.remember()
    this.history.reset()
    fitMap(this.cy)
    const message = `Opened a map of ${file.nodes.length} factors and ${file.edges.length} links`
    const drawingInfo = warnings.filter((warning) => /^Ignored \d+ freehand/.test(warning))
    if (drawingInfo.length) statusMsg(drawingInfo.join('; '))
    alertMsg(
      warnings.length ? `${message}. ${warnings.join('; ')}` : message,
      warnings.length ? 'warn' : 'info',
      warnings.length > 0
    )
  }
}

window.prsm = new App()
