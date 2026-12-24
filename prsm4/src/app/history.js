/*********************************************************************************************

PRSM Participatory System Mapper

Copyright (c) [2022] Nigel Gilbert email: prsm@prsm.uk
This software is licenced under the PolyForm Noncommercial License 1.0.0
<https://polyformproject.org/licenses/noncommercial/1.0.0>
See the file LICENSE.md for details.

Records map changes and restores earlier versions.
********************************************************************************************/

import localForage from 'localforage'
import lzString from 'lz-string'
import { LOCAL } from '../graph/store.js'
import { alertMsg, dragElement, elem, listen, shorten, timeAndDate } from '../shared/utils.js'

const { compressToUTF16, decompressFromUTF16 } = lzString
const MAX_ROLLBACKS = 15
const LABEL_LENGTH = 25
const UNLOGGED_FIELDS = new Set(['x', 'y', 'modified', 'note'])
const NOUNS = { nodes: ['factor', 'factors'], edges: ['link', 'links'] }
const SETTING_ACTIONS = {
  background: () => 'changed the map background colour',
  curve: (value) => `changed the link style to ${String(value).toLowerCase()}`,
  snapToGrid: (value) => `${value ? 'enabled' : 'disabled'} snap to grid`,
  showNotes: (value) => `${value ? 'showed' : 'hid'} note indicators`,
  voting: (value) => `${value ? 'showed' : 'hid'} reactions`,
  legend: (value) => `${value ? 'showed' : 'hid'} the legend`,
  sizing: (value) => `changed factor sizing to ${value}`,
}

const ROLLBACK_ICON = `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="currentColor" viewBox="0 0 16 16"><path d="M1.161 8a6.84 6.84 0 1 0 6.842-6.84.58.58 0 1 1 0-1.16 8 8 0 1 1-6.556 3.412l-.663-.577a.58.58 0 0 1 .227-.997l2.52-.69a.58.58 0 0 1 .728.633l-.332 2.592a.58.58 0 0 1-.956.364l-.643-.56A6.812 6.812 0 0 0 1.16 8z"/><path d="M6.641 11.671V8.843h1.57l1.498 2.828h1.314L9.377 8.665c.897-.3 1.427-1.106 1.427-2.1 0-1.37-.943-2.246-2.456-2.246H5.5v7.352h1.141zm0-3.75V5.277h1.57c.881 0 1.416.499 1.416 1.32 0 .84-.504 1.324-1.386 1.324h-1.6z"/></svg><span class="tooltiptext rollbacktip">Rollback to before this action</span>`

/**
 * Describe the changed records by kind and label or count.
 * @param {'nodes'|'edges'} kind
 * @param {Array<object>} recs records that were changed in the same way
 * @returns {string} e.g. "factor 'Rain'" or "3 links"
 */
function nameOf(kind, recs) {
  const [one, many] = NOUNS[kind]
  if (recs.length > 1) return `${recs.length} ${many}`
  const label = (recs[0].label ?? '').replace(/\s+/g, ' ').trim()
  return label ? `${one} '${shorten(label, LABEL_LENGTH)}'` : `a ${one}`
}

/**
 * Check whether only unlogged fields changed.
 * @param {object} before record before the change
 * @param {object} after record after the change
 * @returns {boolean} Whether the changes should not be logged.
 */
function onlyUnloggedChanges(before, after) {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)])
  return [...keys].every(
    (k) => UNLOGGED_FIELDS.has(k) || JSON.stringify(before[k]) === JSON.stringify(after[k])
  )
}

/**
 * Describe in words what a transaction did to the factors or links
 * @param {'nodes'|'edges'} kind
 * @param {Map<string, object>} before the records before the transaction, by id
 * @param {import('yjs').Map} ymap the records now
 * @param {Set<string>} ids the ids of the records the transaction changed
 * @param {Map<string, object>|import('yjs').Map} nodes Factors used to name link endpoints.
 * @param {Map<string, object>|import('yjs').Map} [previousNodes] Factors before the transaction.
 * @returns {string[]} phrases such as "added factor 'Rain'"
 */
export function describeRecords(kind, before, ymap, ids, nodes, previousNodes = nodes) {
  const groups = { added: [], deleted: [], edited: [] }
  for (const id of ids) {
    const old = before.get(id)
    const now = ymap.get(id)
    if (!old && now) groups.added.push(now)
    else if (old && !now) groups.deleted.push(old)
    else if (old && now && !onlyUnloggedChanges(old, now)) groups.edited.push(now)
  }
  return Object.entries(groups)
    .filter(([, recs]) => recs.length > 0)
    .map(([verb, recs]) => {
      if (kind === 'edges' && recs.length === 1 && (verb === 'added' || verb === 'deleted')) {
        if (verb === 'deleted' && recs[0].label?.trim()) return `deleted ${nameOf(kind, recs)}`
        const factors = verb === 'deleted' ? previousNodes : nodes
        const source = factors?.get(recs[0].source)?.label
        const target = factors?.get(recs[0].target)?.label
        if (source && target) {
          const article = verb === 'deleted' ? 'the' : 'a'
          return `${verb} ${article} link from '${shorten(source.replace(/\s+/g, ' ').trim(), LABEL_LENGTH)}' to '${shorten(target.replace(/\s+/g, ' ').trim(), LABEL_LENGTH)}'`
        }
      }
      return `${verb} ${nameOf(kind, recs)}`
    })
}

/**
 * Describe a style change in the history log.
 * @param {object} style Style record.
 * @returns {string} Description of the change.
 */
function styleAction(style) {
  const name = style?.name?.trim()
  const kind = style?.kind === 'node' ? 'factor' : style?.kind === 'edge' ? 'link' : null
  return name && kind ? `edited the ${name} ${kind} style` : 'edited a style'
}

/**
 * Whether a transaction changed map content (not only the shared history log).
 * @param {import('yjs').Transaction} tr
 * @param {import('../graph/store.js').MapStore} store
 * @returns {boolean}
 */
function touchesMap(tr, store) {
  return (
    tr.changed.has(store.nodes) ||
    tr.changed.has(store.edges) ||
    tr.changed.has(store.clusterArchive) ||
    tr.changed.has(store.styles) ||
    tr.changed.has(store.meta)
  )
}

/**
 * The log of what each user did, shown in the history window, with rollback to the map as it was
 * before an action. The log is shared; the snapshots for rollback are kept in this browser, so a user can
 * roll back only their own actions.
 */
export class History {
  /**
   * Connect the shared history log and optional history window.
   * @param {object} app
   * @param {import('../graph/store.js').MapStore} app.store
   * @param {string} app.room
   * @param {boolean} [app.withUI] whether this page has the history window
   */
  constructor({ store, room, withUI = true }) {
    this.store = store
    this.room = room
    /** Compressed rollback snapshots by action time.
     * @type {Map<number, string>}
     */
    this.rollbacks = new Map()
    this.reset()
    store.doc.on('afterTransaction', (tr) => this.onTransaction(tr))
    if (!withUI) return
    this.window = elem('history-window')
    store.history.observe(() => this.render())
    const header = elem('history-header')
    dragElement(this.window, header)
    header.addEventListener('pointermove', () => this.fitLog())
    window.addEventListener('resize', () => this.fitLog())
    listen('showHistorySwitch', 'click', () => this.show(elem('showHistorySwitch').checked))
    listen('history-close', 'click', () => this.show(false))
    listen('history-copy', 'click', () => this.copy())
  }

  /**
   * Reset comparison state from the live store (after load or rollback).
   * @returns {void}
   */
  reset() {
    const { store } = this
    this.beforeNodes = new Map(store.nodes.entries())
    this.beforeEdges = new Map(store.edges.entries())
    this.beforeClusterArchive = new Map(store.clusterArchive.entries())
    this.beforeMeta = Object.fromEntries(store.meta.entries())
    this.beforeStyles = Object.fromEntries(store.styles.entries())
  }

  /**
   * Build a plain file snapshot from the pre-transaction comparison state.
   * @returns {object} v2 file object suitable for rollback storage
   */
  snapshotFile() {
    return {
      format: 'prsm',
      schemaVersion: this.beforeMeta.schemaVersion ?? 2,
      saved: new Date().toISOString(),
      meta: structuredClone(this.beforeMeta),
      styles: structuredClone(this.beforeStyles),
      nodes: [...this.beforeNodes.entries()].map(([id, rec]) => ({ id, ...structuredClone(rec) })),
      edges: [...this.beforeEdges.entries()].map(([id, rec]) => ({ id, ...structuredClone(rec) })),
      ...(this.beforeClusterArchive.size && {
        clusterArchive: [...this.beforeClusterArchive.entries()].map(([id, rec]) => ({
          id,
          ...structuredClone(rec),
        })),
      }),
    }
  }

  /**
   * Advance comparison state to match the store after a map-affecting transaction.
   * @param {import('yjs').Transaction} tr
   * @returns {void}
   */
  advanceBefore(tr) {
    if (tr.origin === 'load') {
      this.reset()
      return
    }
    const { store } = this
    const archived = tr.changed.get(store.clusterArchive)
    if (archived) {
      for (const id of archived) {
        if (store.clusterArchive.has(id)) {
          this.beforeClusterArchive.set(id, store.clusterArchive.get(id))
        } else {
          this.beforeClusterArchive.delete(id)
        }
      }
    }
    for (const kind of ['nodes', 'edges']) {
      const ids = tr.changed.get(store[kind])
      if (!ids) continue
      const before = kind === 'nodes' ? this.beforeNodes : this.beforeEdges
      for (const id of ids) {
        const rec = store[kind].get(id)
        if (rec) before.set(id, rec)
        else before.delete(id)
      }
    }
    const styles = tr.changed.get(store.styles)
    if (styles) {
      for (const id of styles) {
        if (store.styles.has(id)) this.beforeStyles[id] = store.styles.get(id)
        else delete this.beforeStyles[id]
      }
    }
    const meta = tr.changed.get(store.meta)
    if (meta) {
      for (const key of meta) {
        if (store.meta.has(key)) this.beforeMeta[key] = store.meta.get(key)
        else delete this.beforeMeta[key]
      }
    }
  }

  /**
   * Describe local transactions and update the comparison snapshot.
   * @param {import('yjs').Transaction} tr
   * @returns {void}
   */
  onTransaction(tr) {
    if (!touchesMap(tr, this.store)) return
    if (tr.origin === 'load') {
      this.reset()
      return
    }
    if (tr.origin === LOCAL && tr.meta.has('stylePreview')) {
      if (this.styleEdit?.id === tr.meta.get('stylePreview')) this.styleEdit.changed = true
      this.advanceBefore(tr)
      return
    }
    let text = tr.origin === LOCAL ? this.describe(tr) : null
    const undoManager = this.store.undoManager
    if (tr.origin === undoManager && undoManager.currStackItem) {
      text = undoManager.undoing ? 'undid the last change' : 'redid the last change'
    }
    if (text) this.log(text, this.snapshotFile())
    this.advanceBefore(tr)
  }

  /**
   * Describe a map transaction for the history log.
   * @param {import('yjs').Transaction} tr
   * @returns {string} what the transaction did, or an empty string
   */
  describe(tr) {
    const { store } = this
    const reaction = tr.meta.get('reaction')
    if (reaction) {
      return `${reaction.added ? 'added' : 'removed'} a thumbs ${reaction.side} reaction ${reaction.added ? 'to' : 'from'} '${shorten(reaction.label, LABEL_LENGTH)}'`
    }
    const mergeAction = tr.meta.get('mergeAction')
    if (mergeAction) {
      return `merged a map: added ${mergeAction.nodes} factors, ${mergeAction.edges} links and ${mergeAction.regions} drawing objects, ${mergeAction.conflicts} renamed factor conflicts`
    }
    const clusterAction = tr.meta.get('clusterAction')
    if (clusterAction) {
      if (clusterAction.mode === 'none') return 'removed clustering'
      const names = { style: 'Style', color: 'Colour', louvain: 'Community' }
      const name =
        names[clusterAction.mode] ??
        store.attributeTitles()[clusterAction.mode] ??
        clusterAction.mode
      return clusterAction.count
        ? `clustered the factors according to their ${name}`
        : `found no clusters according to ${name}`
    }
    const parts = []
    const beforeMaps = { nodes: this.beforeNodes, edges: this.beforeEdges }
    for (const kind of ['nodes', 'edges']) {
      const ids = tr.changed.get(store[kind])
      if (ids) {
        parts.push(
          ...describeRecords(
            kind,
            beforeMaps[kind],
            store[kind],
            ids,
            store.nodes,
            this.beforeNodes
          )
        )
      }
    }
    const styles = tr.changed.get(store.styles)
    if (styles) {
      for (const id of styles) {
        const style = store.styles.get(id) ?? this.beforeStyles[id]
        parts.push(styleAction(style))
      }
    }
    const meta = tr.changed.get(store.meta)
    if (meta?.has('title')) parts.push('renamed the map')
    if (meta?.has('settings')) {
      const old = this.beforeMeta.settings ?? {}
      const settings = store.meta.get('settings') ?? {}
      const keys = new Set([...Object.keys(old), ...Object.keys(settings)])
      for (const key of keys) {
        if (JSON.stringify(old[key]) === JSON.stringify(settings[key])) continue
        parts.push(SETTING_ACTIONS[key]?.(settings[key]) ?? 'changed the map settings')
      }
    }
    if (meta && [...meta].some((key) => key !== 'title' && key !== 'settings')) {
      parts.push('changed the map settings')
    }
    return parts.join(', ')
  }

  /**
   * Track a style dialog's original value while it previews changes.
   * @param {{id:string,style:object}} backup Original style.
   * @returns {void}
   */
  beginStyleEdit(backup) {
    this.styleEdit = { ...backup, changed: false }
  }

  /**
   * Record a saved style edit once, retaining a rollback snapshot.
   * @param {boolean} save Whether the edit was saved.
   * @returns {void}
   */
  finishStyleEdit(save) {
    const edit = this.styleEdit
    this.styleEdit = null
    if (!save || !edit?.changed) return
    const current = this.store.styles.get(edit.id)
    if (!current) return
    const before = this.snapshotFile()
    before.styles[edit.id] = structuredClone(edit.style)
    this.log(styleAction(current), before)
  }

  /**
   * Add a record to the log, and keep the map as it was for rollback
   * @param {string} action
   * @param {object} [state] the map before the action; omit if it can't be rolled back to
   * @returns {Promise<void>} Resolves after saving any rollback snapshot.
   */
  async log(action, state) {
    const time = Date.now()
    // Register the snapshot before publishing history so render can show the rollback control
    // immediately (localForage writes finish after the history observe/render runs).
    if (state) this.rollbacks.set(time, compressToUTF16(JSON.stringify(state)))
    this.store.history.push([{ time, user: this.store.userName, action }])
    if (!state) return
    await localForage.setItem(this.key(time), this.rollbacks.get(time))
    this.prune()
  }

  /**
   * Build the local-storage key for a room's rollback snapshot.
   * @param {number} time Action timestamp.
   * @returns {string} Storage key.
   */
  key(time) {
    return `${this.room}${time}`
  }

  /**
   * Delete snapshots of all but the most recent actions.
   * @returns {void}
   */
  prune() {
    const recs = this.store.history.toArray()
    for (const rec of recs.slice(0, Math.max(0, recs.length - MAX_ROLLBACKS))) {
      this.rollbacks.delete(rec.time)
      localForage.removeItem(this.key(rec.time))
    }
  }

  /**
   * Load a compressed rollback snapshot from memory or local storage.
   * @param {number} time Action timestamp.
   * @returns {Promise<string|null>} Compressed file JSON, or null if missing.
   */
  async loadSnapshot(time) {
    if (this.rollbacks.has(time)) return this.rollbacks.get(time)
    const stored = await localForage.getItem(this.key(time))
    if (stored) this.rollbacks.set(time, stored)
    return stored
  }

  /**
   * Show or hide the history window.
   * @param {boolean} on Whether the window should be visible.
   * @returns {void}
   */
  show(on) {
    this.window.classList.toggle('show', on)
    elem('showHistorySwitch').checked = on
    if (on) this.render()
  }

  /**
   * Render the shared history and scroll to its latest entry.
   * @returns {void}
   */
  render() {
    if (!this.window.classList.contains('show')) return
    const log = elem('history-log')
    log.replaceChildren(...this.store.history.toArray().flatMap((rec) => this.entry(rec)))
    const wrapper = elem('history-log-wrapper')
    this.fitLog()
    wrapper.scrollTop = wrapper.scrollHeight
    requestAnimationFrame(() => {
      if (this.window.classList.contains('show')) wrapper.scrollTop = wrapper.scrollHeight
    })
  }

  /**
   * Keep the scrollable log within the visible viewport.
   * @returns {void}
   */
  fitLog() {
    if (!this.window.classList.contains('show')) return
    const wrapper = elem('history-log-wrapper')
    const atBottom = wrapper.scrollHeight - wrapper.clientHeight - wrapper.scrollTop <= 1
    const available = window.innerHeight - wrapper.getBoundingClientRect().top - 8
    wrapper.style.maxHeight = `${Math.max(0, Math.min(500, available))}px`
    if (atBottom) wrapper.scrollTop = wrapper.scrollHeight
  }

  /**
   * Create the cells for one history entry.
   * @param {{time:number,user:string,action:string}} rec
   * @returns {HTMLElement[]} the three cells of a row of the log
   */
  entry(rec) {
    const time = document.createElement('div')
    time.className = 'history-time'
    time.textContent = `${timeAndDate(rec.time)}: `
    const action = document.createElement('div')
    action.className = 'history-action'
    action.textContent = `${rec.user} ${rec.action}`
    const rollback = document.createElement('div')
    rollback.className = 'history-rollback'
    this.attachRollback(rollback, rec)
    return [time, action, rollback]
  }

  /**
   * Show a rollback control once a snapshot is known to exist for this entry.
   * @param {HTMLElement} cell Rollback cell.
   * @param {{time:number,user:string,action:string}} rec History record.
   * @returns {void}
   */
  attachRollback(cell, rec) {
    const show = () => this.addRollback(cell, rec)
    // Cells are not connected until replaceChildren finishes; defer so isConnected passes.
    if (this.rollbacks.has(rec.time)) {
      queueMicrotask(show)
      return
    }
    this.loadSnapshot(rec.time)
      .then((state) => state && show())
      .catch((error) => console.error('Could not load history snapshot:', error))
  }

  /**
   * Add a rollback control for an action with a saved snapshot.
   * @param {HTMLElement} cell Rollback cell.
   * @param {object} rec History record.
   * @returns {void}
   */
  addRollback(cell, rec) {
    if (!cell.isConnected || cell.childElementCount) return
    const wrapper = elem('history-log-wrapper')
    const atBottom = wrapper.scrollHeight - wrapper.clientHeight - wrapper.scrollTop <= 24
    const tip = document.createElement('div')
    tip.className = 'tooltip'
    tip.innerHTML = ROLLBACK_ICON
    tip.addEventListener('click', () => this.rollback(rec.time))
    cell.append(tip)
    if (atBottom) wrapper.scrollTop = wrapper.scrollHeight
  }

  /**
   * Put the map back as it was before an action
   * @param {number} time identifies the action
   * @returns {Promise<void>} Resolves after rollback completes or is cancelled.
   */
  async rollback(time) {
    const state = await this.loadSnapshot(time)
    if (!state) return
    if (!confirm(`Roll back the map to what it was before ${timeAndDate(time)}?`)) return
    // Keep the pre-rollback map so the rollback log entry can itself be rolled back.
    const beforeRollback = this.snapshotFile()
    this.store.loadFile(JSON.parse(decompressFromUTF16(state)))
    this.rollbacks.delete(time)
    localForage.removeItem(this.key(time))
    this.reset()
    this.log(`rolled back the map to what it was before ${timeAndDate(time, true)}`, beforeRollback)
    alertMsg('The map has been rolled back', 'info')
  }

  /**
   * Copy the shared history log to the clipboard.
   * @returns {void}
   */
  copy() {
    const text = this.store.history
      .toArray()
      .map((rec) => `${timeAndDate(rec.time, true)}: ${rec.user} ${rec.action}`)
      .join('\n')
    navigator.clipboard.writeText(text).then(
      () => alertMsg('History copied to the clipboard', 'info'),
      (error) => {
        console.error('Could not copy history:', error)
        alertMsg(`Could not copy the history: ${error.message}`, 'error')
      }
    )
  }
}
