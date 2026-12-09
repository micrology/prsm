import * as Y from 'yjs'
import * as syncProtocol from 'y-protocols/sync'
import * as awarenessProtocol from 'y-protocols/awareness'

import * as encoding from 'lib0/encoding'
import * as decoding from 'lib0/decoding'
import * as map from 'lib0/map'

import * as eventloop from 'lib0/eventloop'
import { LeveldbPersistence, PREFERRED_TRIM_SIZE } from './y-leveldb.js'

import { memoryUsage } from 'node:process'

import { callbackHandler, isCallbackSet } from './callback.js'
import { legacyRoomSnapshot } from '../../src/app/legacy-room.js'
import { MapStore } from '../../src/graph/store.js'

const verbose = process.env.VERBOSE === 'true' || process.env.VERBOSE === '1'
const CALLBACK_DEBOUNCE_WAIT = parseInt(process.env.CALLBACK_DEBOUNCE_WAIT || '2000')
const CALLBACK_DEBOUNCE_MAXWAIT = parseInt(process.env.CALLBACK_DEBOUNCE_MAXWAIT || '10000')

const debouncer = eventloop.createDebouncer(CALLBACK_DEBOUNCE_WAIT, CALLBACK_DEBOUNCE_MAXWAIT)

const wsReadyStateConnecting = 0
const wsReadyStateOpen = 1
const wsReadyStateClosing = 2 // eslint-disable-line
const wsReadyStateClosed = 3 // eslint-disable-line

/**
 * Log message to console with timestamp when verbose mode is enabled
 * @param {string} msg
 */
const log = (msg) => {
  if (verbose) {
    console.log(`${new Date().toLocaleTimeString()} ${msg}`)
  }
}

const reportMemory = () => {
  const mem = memoryUsage()
  return `Total Memory: ${Math.round(mem.rss / 1024 / 1024)} MB; ` /* +
    `Heap: ${Math.round(mem.heapUsed / 1024 / 1024)} MB of ${Math.round(mem.heapTotal / 1024 / 1024)} MB; ` +
    `External: ${Math.round(mem.external / 1024 / 1024)} MB. ` */ // C++ objects
}

log(`Initial memory use: ${reportMemory()}`)

// disable gc when using snapshots!
const gcEnabled = process.env.GC !== 'false' && process.env.GC !== '0'
const persistenceDir = process.env.YPERSISTENCE
/**
 * @type {{bindState: function(string,WSSharedDoc):void, writeState:function(string,WSSharedDoc):Promise<any>, provider: any}|null}
 */
let persistence = null
if (typeof persistenceDir === 'string') {
  console.info('Persisting documents to "' + persistenceDir + '"')
  // @ts-ignore
  const ldb = new LeveldbPersistence(persistenceDir)
  persistence = {
    provider: ldb,
    bindState: async (docName, ydoc) => {
      // Read raw binary updates and apply directly to the live doc.
      // This avoids creating a temporary Y.Doc, roughly halving peak memory.
      //log(`bindState: loading "${docName}". ${reportMemory()}`)
      const updates = await ldb.getDocUpdates(docName)
      /* const totalBytes = updates.reduce((sum, u) => sum + u.byteLength, 0)
       log(
        `bindState: read ${updates.length} updates ` +
          `(${Math.round(totalBytes / 1024 / 1024)} MB) for "${docName}". ${reportMemory()}`
      ) */
      if (updates.length > 0) {
        const merged = updates.length > 1 ? Y.mergeUpdates(updates) : updates[0]
        Y.applyUpdate(ydoc, merged)
      }

      // If many updates were stored, flush to a single compacted entry
      if (updates.length > PREFERRED_TRIM_SIZE) {
        const update = Y.encodeStateAsUpdate(ydoc)
        const sv = Y.encodeStateVector(ydoc)
        await ldb.flushDocumentState(docName, update, sv)
      }

      /* log(`bindState: complete for "${docName}". ${reportMemory()}`) */

      // Store the update handler so we can remove it later
      const persistenceUpdateHandler = (update) => {
        ydoc._persistenceWrite = ldb.storeUpdate(docName, update)
        ydoc._persistenceWrite.catch((error) =>
          console.error(`Error storing update for "${docName}":`, error)
        )
      }
      ydoc._persistenceUpdateHandler = persistenceUpdateHandler
      ydoc.on('update', persistenceUpdateHandler)
    },
    writeState: async (docName, ydoc) => {
      // Empty-room compaction only. Live rooms already append via storeUpdate;
      // flushing a snapshot while clients are attached can clear newer clocks.
      if (ydoc.conns?.size > 0) {
        return
      }
      const update = Y.encodeStateAsUpdate(ydoc)
      const sv = Y.encodeStateVector(ydoc)
      if (ydoc.conns?.size > 0) {
        return
      }
      await ldb.flushDocumentState(docName, update, sv)
    },
  }
} else {
  console.info('No persistence database configured.')
}

/**
 * @param {{bindState: function(string,WSSharedDoc):void,
 * writeState:function(string,WSSharedDoc):Promise<any>,provider:any}|null} persistence_
 */
export const setPersistence = (persistence_) => {
  persistence = persistence_
}

/**
 * @return {null|{bindState: function(string,WSSharedDoc):void,
 * writeState:function(string,WSSharedDoc):Promise<any>}|null} used persistence layer
 */
export const getPersistence = () => persistence

/**
 * @type {Map<string,WSSharedDoc>}
 */
export const docs = new Map()

const messageSync = 0
const messageAwareness = 1
// const messageAuth = 2

/**
 * Whether the shared map is locked as view-only in document metadata.
 * Clients may still sync and exchange awareness; document writes are rejected.
 * @param {Y.Doc} doc Shared Yjs document.
 * @returns {boolean} True when meta.viewOnly is set.
 */
export const isReadOnlyDoc = (doc) => Boolean(doc.getMap('meta').get('viewOnly'))

/**
 * Handle a client sync payload, applying updates only when the room is writable.
 * SyncStep1 still answers with the server state so viewers can load the map.
 * @param {decoding.Decoder} decoder Client message body after the outer sync type.
 * @param {encoding.Encoder} encoder Reply buffer (may stay empty).
 * @param {Y.Doc} doc Shared document.
 * @param {any} transactionOrigin Origin stored on applied updates (usually the socket).
 * @returns {number} Inner y-protocols sync message type.
 */
export const readSyncMessageRespectingReadOnly = (decoder, encoder, doc, transactionOrigin) => {
  if (!isReadOnlyDoc(doc)) {
    return syncProtocol.readSyncMessage(decoder, encoder, doc, transactionOrigin)
  }
  const messageType = decoding.readVarUint(decoder)
  switch (messageType) {
    case syncProtocol.messageYjsSyncStep1:
      syncProtocol.readSyncStep1(decoder, encoder, doc)
      break
    case syncProtocol.messageYjsSyncStep2:
    case syncProtocol.messageYjsUpdate:
      // Drain the update payload without applying it so the connection stays healthy.
      decoding.readVarUint8Array(decoder)
      log(
        `Rejected write to read-only document "${'name' in doc && doc.name ? doc.name : 'unknown'}"`
      )
      break
    default:
      throw new Error('Unknown message type')
  }
  return messageType
}

/**
 * @param {Uint8Array} update
 * @param {any} _origin
 * @param {WSSharedDoc} doc
 * @param {any} _tr
 */
const updateHandler = (update, _origin, doc, _tr) => {
  if (doc._initializing) return
  const encoder = encoding.createEncoder()
  encoding.writeVarUint(encoder, messageSync)
  syncProtocol.writeUpdate(encoder, update)
  const message = encoding.toUint8Array(encoder)
  doc.conns.forEach((_, conn) => send(doc, conn, message))
}

/**
 * @type {(ydoc: Y.Doc) => Promise<void>}
 */
let contentInitializor = (_ydoc) => Promise.resolve()

/**
 * This function is called once every time a Yjs document is created. You can
 * use it to pull data from an external source or initialize content.
 *
 * @param {(ydoc: Y.Doc) => Promise<void>} f
 */
export const setContentInitializor = (f) => {
  contentInitializor = f
}

export class WSSharedDoc extends Y.Doc {
  /**
   * @param {string} name
   */
  constructor(name) {
    super({ gc: gcEnabled })
    this.name = name
    this._initializing = true
    /**
     * Maps from conn to set of controlled user ids. Delete all user ids from awareness when this conn is closed
     * @type {Map<Object, Set<number>>}
     */
    this.conns = new Map()
    /**
     * @type {awarenessProtocol.Awareness}
     */
    this.awareness = new awarenessProtocol.Awareness(this)
    this.awareness.setLocalState(null)
    /**
     * @param {{ added: Array<number>, updated: Array<number>, removed: Array<number> }} changes
     * @param {Object | null} conn Origin is the connection that made the change
     */
    const awarenessChangeHandler = ({ added, updated, removed }, conn) => {
      const changedClients = added.concat(updated, removed)
      if (conn !== null) {
        const connControlledIDs = /** @type {Set<number>} */ (this.conns.get(conn))
        if (connControlledIDs !== undefined) {
          added.forEach((clientID) => {
            connControlledIDs.add(clientID)
          })
          removed.forEach((clientID) => {
            connControlledIDs.delete(clientID)
          })
        }
      }
      // broadcast awareness update
      const encoder = encoding.createEncoder()
      encoding.writeVarUint(encoder, messageAwareness)
      encoding.writeVarUint8Array(
        encoder,
        awarenessProtocol.encodeAwarenessUpdate(this.awareness, changedClients)
      )
      const buff = encoding.toUint8Array(encoder)
      this.conns.forEach((_, c) => {
        send(this, c, buff)
      })
    }
    // Store handler references for cleanup
    this._awarenessChangeHandler = awarenessChangeHandler
    this._updateHandler = /** @type {any} */ (updateHandler)

    this.awareness.on('update', this._awarenessChangeHandler)
    this.on('update', this._updateHandler)
    if (isCallbackSet) {
      this._callbackUpdateHandler = (_update, _origin, doc) => {
        // Use weak reference to avoid holding document in closure
        const docName = doc.name
        debouncer(() => {
          const currentDoc = docs.get(docName)
          if (currentDoc) {
            callbackHandler(currentDoc)
          }
        })
      }
      this.on('update', this._callbackUpdateHandler)
    }
    this.whenInitialized = contentInitializor(this)
    /** True while an empty-room teardown (flush + possible eviction) is in flight */
    this._pendingDestroy = false
    this._migrationReaders = 0
  }

  /**
   * Cleanup all event handlers and destroy document
   */
  cleanup() {
    // Remove event handlers
    if (this._awarenessChangeHandler) {
      this.awareness.off('update', this._awarenessChangeHandler)
      this._awarenessChangeHandler = null
    }
    if (this._updateHandler) {
      this.off('update', this._updateHandler)
      this._updateHandler = null
    }
    if (this._callbackUpdateHandler) {
      this.off('update', this._callbackUpdateHandler)
      this._callbackUpdateHandler = null
    }
    if (this._persistenceUpdateHandler) {
      this.off('update', this._persistenceUpdateHandler)
      this._persistenceUpdateHandler = null
    }

    // Clear awareness states
    this.awareness.destroy()

    // Clear connections map
    this.conns.clear()

    // Destroy the document
    this.destroy()
  }
}

/**
 * Gets a Y.Doc by name, whether in memory or on disk
 *
 * @param {string} docname - the name of the Y.Doc to find or create
 * @param {boolean} gc - whether to allow gc on the doc (applies only when created)
 * @return {WSSharedDoc}
 */
export const getYDoc = (docname, gc = true, migrate = true) => {
  return map.setIfUndefined(docs, docname, () => {
    const doc = new WSSharedDoc(docname)
    doc.gc = gc
    docs.set(docname, doc)
    doc.whenInitialized = doc.whenInitialized
      .then(() => persistence?.bindState(docname, doc))
      .then(() => migrate && migrateLegacyRoom(doc))
      .then(() => {
        doc._initializing = false
      })
    return doc
  })
}

/**
 * Import an old room before any PRSM 4 client can synchronize with its new document.
 * @param {WSSharedDoc} doc PRSM 4 document.
 * @returns {Promise<void>}
 */
async function migrateLegacyRoom(doc) {
  if (!doc.name.startsWith('prsm4') || Y.decodeStateVector(Y.encodeStateVector(doc)).size) return
  const legacy = getYDoc(`prsm${doc.name.slice(5)}`, true, false)
  legacy._migrationReaders++
  try {
    await legacy.whenInitialized
    if (legacy.getMap('meta').get('schemaVersion') === 2) {
      throw new Error('Legacy room name conflicts with an existing PRSM 4 room')
    }
    const snapshot = legacyRoomSnapshot(legacy)
    if (!snapshot) return
    const store = new MapStore(doc)
    try {
      doc.transact(() => {
        store.loadFile(snapshot.file, { replaceHistory: true })
        if (snapshot.warnings.length) {
          doc.getMap('meta').set('legacyMigrationWarnings', snapshot.warnings)
        }
      }, 'load')
      await doc._persistenceWrite
    } finally {
      store.undoManager.destroy()
    }
  } finally {
    legacy._migrationReaders--
    if (!legacy._migrationReaders && !legacy.conns.size) destroyDocument(legacy.name, legacy)
  }
}

/**
 * @param {any} conn
 * @param {WSSharedDoc} doc
 * @param {Uint8Array} message
 */
const messageListener = async (conn, doc, message) => {
  try {
    // Ensure persistence has loaded before processing sync messages
    if (doc.whenInitialized) {
      await doc.whenInitialized
    }

    const encoder = encoding.createEncoder()
    const decoder = decoding.createDecoder(message)
    const messageType = decoding.readVarUint(decoder)
    switch (messageType) {
      case messageSync:
        encoding.writeVarUint(encoder, messageSync)
        // Drop client updates once meta.viewOnly is set; still answer SyncStep1.
        readSyncMessageRespectingReadOnly(decoder, encoder, doc, conn)

        // If the `encoder` only contains the type of reply message and no
        // message, there is no need to send the message. When `encoder` only
        // contains the type of reply, its length is 1.
        if (encoding.length(encoder) > 1) {
          send(doc, conn, encoding.toUint8Array(encoder))
        }
        break
      case messageAwareness: {
        awarenessProtocol.applyAwarenessUpdate(
          doc.awareness,
          decoding.readVarUint8Array(decoder),
          conn
        )
        break
      }
    }
  } catch (err) {
    console.error(err)
    // @ts-ignore
    doc.emit('error', [err])
  }
}

/**
 * Whether empty-room teardown may remove this doc from the in-memory cache.
 * @param {Map<string, WSSharedDoc>} docMap
 * @param {string} docname
 * @param {WSSharedDoc} doc
 * @return {boolean}
 */
export const shouldEvictDoc = (docMap, docname, doc) =>
  doc.conns.size === 0 && !doc._migrationReaders && docMap.get(docname) === doc

/**
 * Complete teardown when the room is still empty and this instance is still cached.
 * Clears `_pendingDestroy` when eviction is aborted so a later last-close can retry.
 * @param {string} docname
 * @param {WSSharedDoc} doc
 */
const finishDestroyDocument = (docname, doc) => {
  if (!shouldEvictDoc(docs, docname, doc)) {
    doc._pendingDestroy = false
    return
  }
  if (persistence === null && Y.decodeStateVector(Y.encodeStateVector(doc)).size) {
    doc._pendingDestroy = false
    log(`Keeping document "${docname}" in memory (no persistence configured).`)
    return
  }
  doc.cleanup()
  docs.delete(docname)
  if (docs.size === 0) {
    log('No remaining documents in memory.')
    log(`${reportMemory()}`)
  }
}

/**
 * Destroy a document and clean up all references.
 * Eviction is connection-aware: a client may rejoin while persistence flushes.
 * @param {string} docname
 * @param {WSSharedDoc} doc
 */
export const destroyDocument = (docname, doc) => {
  if (doc._pendingDestroy || doc._migrationReaders) {
    return
  }
  doc._pendingDestroy = true

  if (persistence !== null) {
    ;(async () => {
      try {
        // Skip compaction if someone already rejoined; incremental updates cover live rooms.
        if (doc.conns.size === 0) {
          await persistence.writeState(docname, doc)
        }
      } catch (err) {
        console.error('Error writing state for', docname, err)
      } finally {
        finishDestroyDocument(docname, doc)
      }
    })()
  } else {
    finishDestroyDocument(docname, doc)
  }
}

/**
 * @param {WSSharedDoc} doc
 * @param {any} conn
 */
const closeConn = (doc, conn) => {
  if (doc.conns.has(conn)) {
    /**
     * @type {Set<number>}
     */
    // @ts-ignore
    const controlledIds = doc.conns.get(conn)
    doc.conns.delete(conn)
    awarenessProtocol.removeAwarenessStates(doc.awareness, Array.from(controlledIds), null)
    if (doc.conns.size === 0) {
      log(`All connections closed for document "${doc.name}".`)
      log(`${docs.size} documents remaining. ${reportMemory()}`)
      destroyDocument(doc.name, doc)
    }
  }
  conn.close()
}

/**
 * @param {WSSharedDoc} doc
 * @param {import('ws').WebSocket} conn
 * @param {Uint8Array} m
 */
const send = (doc, conn, m) => {
  if (conn.readyState !== wsReadyStateConnecting && conn.readyState !== wsReadyStateOpen) {
    closeConn(doc, conn)
  }
  try {
    conn.send(m, {}, (err) => {
      err != null && closeConn(doc, conn)
    })
  } catch (e) {
    closeConn(doc, conn)
  }
}

const pingTimeout = 30000

/**
 * @param {import('ws').WebSocket} conn
 * @param {import('http').IncomingMessage} req
 * @param {any} opts
 */
export const setupWSConnection = async (
  conn,
  req,
  { docName = (req.url || '').slice(1).split('?')[0], gc = true } = {}
) => {
  conn.binaryType = 'arraybuffer'
  // get doc, initialize if it does not exist yet
  const doc = getYDoc(docName, gc)
  doc.conns.set(conn, new Set())
  log(
    `Connection opened. There are ${doc.conns.size} connections for document "${doc.name}". ${reportMemory()}`
  )
  // Message handler - store reference for cleanup
  const messageHandler = /** @param {ArrayBuffer} message */ (message) => {
    messageListener(conn, doc, new Uint8Array(message))
  }
  conn.on('message', messageHandler)

  // Check if connection is still alive
  let pongReceived = true
  const pingInterval = setInterval(() => {
    if (!pongReceived) {
      if (doc.conns.has(conn)) {
        closeConn(doc, conn)
      }
      clearInterval(pingInterval)
    } else if (doc.conns.has(conn)) {
      pongReceived = false
      try {
        conn.ping()
      } catch (e) {
        closeConn(doc, conn)
        clearInterval(pingInterval)
      }
    }
  }, pingTimeout)

  // Close handler
  const closeHandler = () => {
    closeConn(doc, conn)
    clearInterval(pingInterval)
  }
  conn.on('close', closeHandler)

  // Pong handler
  const pongHandler = () => {
    pongReceived = true
  }
  conn.on('pong', pongHandler)

  // Ensure the document is fully loaded from persistence before sending
  // sync step 1, so the state vector reflects the actual stored data.
  // Without this, an empty state vector is sent, forcing the client to
  // re-encode the entire document state in its sync step 2 response.
  try {
    await doc.whenInitialized
    // send sync step 1
    const encoder = encoding.createEncoder()
    encoding.writeVarUint(encoder, messageSync)
    syncProtocol.writeSyncStep1(encoder, doc)
    send(doc, conn, encoding.toUint8Array(encoder))
    const awarenessStates = doc.awareness.getStates()
    if (awarenessStates.size > 0) {
      const encoder = encoding.createEncoder()
      encoding.writeVarUint(encoder, messageAwareness)
      encoding.writeVarUint8Array(
        encoder,
        awarenessProtocol.encodeAwarenessUpdate(doc.awareness, Array.from(awarenessStates.keys()))
      )
      send(doc, conn, encoding.toUint8Array(encoder))
    }
  } catch (error) {
    console.error(`Error initializing document "${doc.name}":`, error)
    conn.close(1011, 'Document initialization failed')
  }
}
