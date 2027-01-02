import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import * as Y from 'yjs'
import { WebsocketProvider } from 'y-websocket'
import WebSocket from 'ws'
import { readLegacyRoom } from '../../src/app/legacy-room.js'

/** Reserve an available local port. */
async function unusedPort() {
  const server = createServer()
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = server.address().port
  await new Promise((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve()))
  )
  return port
}

/** Wait for the local server or a synchronized document. */
async function waitFor(check) {
  const deadline = Date.now() + 10000
  while (!check()) {
    if (Date.now() > deadline) throw new Error('Timed out waiting for legacy room test')
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
}

test('reads the legacy room without altering it and distinguishes an empty room', async () => {
  const port = await unusedPort()
  const env = { ...process.env, HOST: '127.0.0.1', PORT: String(port), VERBOSE: '1' }
  delete env.YPERSISTENCE
  const server = spawn(process.execPath, ['prsm4/ws-server/src/server.js'], { env })
  let output = ''
  server.stdout.on('data', (data) => (output += data))
  server.stderr.on('data', (data) => (output += data))
  const doc = new Y.Doc()
  const observer = new Y.Doc()
  const first = new Y.Doc()
  const second = new Y.Doc()
  let writer
  let reader
  let firstClient
  let secondClient
  try {
    await waitFor(() => output.includes('running at'))
    const url = `ws://127.0.0.1:${port}`
    doc.getMap('nodes').set('a', {
      id: 'a',
      label: 'Old factor',
      x: 1,
      y: 2,
      portal: 'OTHER-ROOM',
    })
    doc.getMap('nodes').set('b', { id: 'b', label: 'Another factor', x: 3, y: 4 })
    doc.getMap('edges').set('ab', { id: 'ab', from: 'a', to: 'b', att1: 'strong' })
    doc.getMap('network').set('attributeTitles', { att1: 'Strength' })
    doc.getMap('drawing').set('rect', { type: 'rect', width: 10, height: 20 })
    doc.getMap('drawing').set('path', { type: 'path' })
    doc.getMap('network').set('mapTitle', 'Legacy title')
    doc.getArray('history').push([{ time: 1, user: 'Tester', action: 'made map' }])
    writer = new WebsocketProvider(url, 'prsmLEGACY-TEST', doc, { WebSocketPolyfill: WebSocket })
    reader = new WebsocketProvider(url, 'prsmLEGACY-TEST', observer, {
      WebSocketPolyfill: WebSocket,
    })

    await waitFor(() => reader.synced && observer.getMap('drawing').has('rect'))
    const result = await readLegacyRoom(url, 'LEGACY-TEST', { WebSocketPolyfill: WebSocket })
    assert.equal(result.file.nodes[0].label, 'Old factor')
    assert.equal(result.file.regions[0].kind, 'rect')
    assert.equal(observer.getMap('drawing').get('rect').type, 'rect')
    assert.equal(await readLegacyRoom(url, 'EMPTY-TEST', { WebSocketPolyfill: WebSocket }), null)
    firstClient = new WebsocketProvider(url, 'prsm4LEGACY-TEST', first, {
      WebSocketPolyfill: WebSocket,
    })
    secondClient = new WebsocketProvider(url, 'prsm4LEGACY-TEST', second, {
      WebSocketPolyfill: WebSocket,
    })
    await waitFor(() => firstClient.synced && secondClient.synced)
    for (const migrated of [first, second]) {
      assert.equal(migrated.getMap('meta').get('title'), 'Legacy title')
      assert.equal(migrated.getMap('nodes').get('a').label, 'Old factor')
      assert.equal(migrated.getMap('nodes').get('a').portal, 'OTHER-ROOM')
      assert.equal(migrated.getMap('edges').get('ab').att1, 'strong')
      assert.equal(migrated.getMap('meta').get('attributeTitles').att1, 'Strength')
      assert.equal(migrated.getMap('regions').get('rect').kind, 'rect')
      assert.equal(migrated.getArray('history').length, 1)
      assert.match(migrated.getMap('meta').get('legacyMigrationWarnings')[0], /freehand/)
    }
    first.getMap('nodes').set('a', { label: 'Edited factor', x: 1, y: 2 })
    await waitFor(() => second.getMap('nodes').get('a')?.label === 'Edited factor')
    assert.equal(doc.getMap('nodes').get('a').label, 'Old factor')
  } finally {
    writer?.destroy()
    reader?.destroy()
    firstClient?.destroy()
    secondClient?.destroy()
    doc.destroy()
    observer.destroy()
    first.destroy()
    second.destroy()
    server.kill('SIGTERM')
    await new Promise((resolve) => server.once('exit', resolve))
  }
})

test('persisted PRSM 4 maps are not replaced by a later legacy room', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'prsm4-migration-'))
  const port = await unusedPort()
  const env = {
    ...process.env,
    HOST: '127.0.0.1',
    PORT: String(port),
    VERBOSE: '1',
    YPERSISTENCE: dir,
  }
  const url = `ws://127.0.0.1:${port}`
  let server
  let output = ''
  const clients = []
  /** Start a server against the same persistent database. */
  async function start() {
    output = ''
    server = spawn(process.execPath, ['prsm4/ws-server/src/server.js'], { env })
    server.stdout.on('data', (data) => (output += data))
    server.stderr.on('data', (data) => (output += data))
    await waitFor(() => output.includes('running at'))
  }
  /** Stop this test's server after all clients disconnect. */
  async function stop() {
    for (const { provider, doc } of clients.splice(0)) {
      provider.destroy()
      doc.destroy()
    }
    await waitFor(() => output.includes('No remaining documents in memory.'))
    server.kill('SIGTERM')
    await new Promise((resolve) => server.once('exit', resolve))
    server = null
  }
  /** Join a room and retain the client for cleanup. */
  async function connect(room) {
    const doc = new Y.Doc()
    const provider = new WebsocketProvider(url, room, doc, { WebSocketPolyfill: WebSocket })
    clients.push({ provider, doc })
    await waitFor(() => provider.synced)
    return doc
  }
  /** Disconnect a witness once its updates have been observed. */
  function disconnect(doc) {
    const index = clients.findIndex((client) => client.doc === doc)
    const [client] = clients.splice(index, 1)
    client.provider.destroy()
    client.doc.destroy()
  }
  try {
    await start()
    const existing = await connect('prsm4SAVED')
    const witness = await connect('prsm4SAVED')
    existing.getMap('meta').set('title', 'Existing PRSM 4 map')
    existing.getMap('nodes').set('native', { label: 'Keep me' })
    await waitFor(() => witness.getMap('nodes').has('native'))
    disconnect(witness)
    const legacy = await connect('prsmSAVED')
    legacy.getMap('nodes').set('old', { id: 'old', label: 'Do not import', x: 0, y: 0 })
    const legacyWitness = await connect('prsmSAVED')
    await waitFor(() => legacyWitness.getMap('nodes').has('old'))
    disconnect(legacyWitness)
    const original = await connect('prsmORIGINAL')
    original.getMap('nodes').set('legacy', {
      id: 'legacy',
      label: 'Saved legacy',
      x: 4,
      y: 5,
      portal: 'OTHER-ROOM',
    })
    original.getMap('nodes').set('other', {
      id: 'other',
      label: 'Other',
      x: 6,
      y: 7,
      grp: 'missing-style',
    })
    original.getMap('nodes').set('invalid-position', {
      id: 'invalid-position',
      label: 'Invalid position',
      x: NaN,
      y: 7,
    })
    original.getMap('edges').set('link', {
      id: 'link',
      from: 'legacy',
      to: 'other',
      att1: 'kept',
      smooth: { type: 'curvedCW', roundness: 0.2 },
    })
    original.getMap('edges').set('other', {
      id: 'other',
      from: 'legacy',
      to: 'other',
      label: 'Collision',
    })
    original.getMap('network').set('attributeTitles', { att1: 'Importance' })
    const originalWitness = await connect('prsmORIGINAL')
    await waitFor(
      () =>
        originalWitness.getMap('nodes').has('invalid-position') &&
        originalWitness.getMap('network').has('attributeTitles')
    )
    disconnect(originalWitness)
    const broken = await connect('prsmBROKEN')
    broken.getMap('nodes').set('damaged', null)
    const brokenWitness = await connect('prsmBROKEN')
    await waitFor(() => brokenWitness.getMap('nodes').has('damaged'))
    disconnect(brokenWitness)
    const unusual = await connect('prsmMIXED.custom-123')
    unusual.getMap('nodes').set('a', { id: 'a', label: 'Unusual room', x: 1, y: 2 })
    const unusualWitness = await connect('prsmMIXED.custom-123')
    await waitFor(() => unusualWitness.getMap('nodes').has('a'))
    const unusualMigrated = await connect('prsm4MIXED.custom-123')
    assert.equal(unusualMigrated.getMap('nodes').get('a').label, 'Unusual room')
    disconnect(unusualWitness)
    disconnect(unusualMigrated)
    disconnect(unusual)
    const collision = await connect('prsm4CONFLICT')
    collision.getMap('meta').set('schemaVersion', 2)
    collision.getMap('nodes').set('native', { label: 'Existing native map' })
    const collisionWitness = await connect('prsm4CONFLICT')
    await waitFor(
      () =>
        collisionWitness.getMap('meta').get('schemaVersion') === 2 &&
        collisionWitness.getMap('nodes').has('native')
    )
    disconnect(collisionWitness)
    const conflicted = new Y.Doc()
    const conflictedClient = new WebsocketProvider(url, 'prsm44CONFLICT', conflicted, {
      WebSocketPolyfill: WebSocket,
    })
    clients.push({ provider: conflictedClient, doc: conflicted })
    await waitFor(() => output.includes('Legacy room name conflicts with an existing PRSM 4 room'))
    assert.equal(conflictedClient.synced, false)
    const failed = new Y.Doc()
    const failedClient = new WebsocketProvider(url, 'prsm4BROKEN', failed, {
      WebSocketPolyfill: WebSocket,
    })
    clients.push({ provider: failedClient, doc: failed })
    await waitFor(() => output.includes('invalid factor record'))
    assert.equal(failedClient.synced, false)
    await stop()
    await start()
    const repaired = await connect('prsmBROKEN')
    assert.equal(repaired.getMap('nodes').get('damaged'), null)
    repaired.getMap('nodes').set('damaged', { id: 'damaged', label: 'Recovered', x: 0, y: 0 })
    const repairedWitness = await connect('prsmBROKEN')
    await waitFor(() => repairedWitness.getMap('nodes').get('damaged')?.label === 'Recovered')
    const retry = await connect('prsm4BROKEN')
    assert.equal(retry.getMap('nodes').get('damaged').label, 'Recovered')
    const restored = await connect('prsm4SAVED')
    assert.equal(restored.getMap('meta').get('title'), 'Existing PRSM 4 map')
    assert.equal(restored.getMap('nodes').get('native').label, 'Keep me')
    assert.equal(restored.getMap('nodes').has('old'), false)
    const migrated = await connect('prsm4ORIGINAL')
    assert.equal(migrated.getMap('nodes').get('legacy').label, 'Saved legacy')
    assert.equal(migrated.getMap('edges').get('link').att1, 'kept')
    await stop()
    await start()
    const reopened = await connect('prsm4ORIGINAL')
    assert.equal(reopened.getMap('nodes').get('legacy').label, 'Saved legacy')
    assert.equal(reopened.getMap('nodes').get('legacy').portal, 'OTHER-ROOM')
    assert.equal(reopened.getMap('edges').get('link').att1, 'kept')
    assert.equal(reopened.getMap('meta').get('attributeTitles').att1, 'Importance')
    assert.equal(reopened.getMap('nodes').get('invalid-position').x, 0)
    assert.match(
      reopened.getMap('meta').get('legacyMigrationWarnings').join('; '),
      /1 legacy factor had invalid coordinates/
    )
    assert.match(
      reopened.getMap('meta').get('legacyMigrationWarnings').join('; '),
      /Unknown styles were replaced with base styles \(affected elements: 1\)/
    )
    assert.match(
      reopened.getMap('meta').get('legacyMigrationWarnings').join('; '),
      /legacy link curves may look different \(affected links: 1\)/
    )
    assert.equal(reopened.getMap('edges').get('other-e').label, 'Collision')
    assert.match(
      reopened.getMap('meta').get('legacyMigrationWarnings').join('; '),
      /Link IDs were changed to avoid conflicts \(affected links: 1\)/
    )
    const source = await connect('prsmORIGINAL')
    assert.ok(Number.isNaN(source.getMap('nodes').get('invalid-position').x))
    const preservedCollision = await connect('prsm4CONFLICT')
    assert.equal(preservedCollision.getMap('nodes').get('native').label, 'Existing native map')
  } finally {
    if (server) await stop()
    await rm(dir, { recursive: true, force: true })
  }
})
