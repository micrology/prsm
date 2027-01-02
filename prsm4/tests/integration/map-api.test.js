import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createServer as createHttpServer } from 'node:http'
import { createServer } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import * as Y from 'yjs'
import { WebsocketProvider } from 'y-websocket'
import WebSocket from 'ws'
import { createDefaultMap } from '../../src/graph/defaults.js'
import { MapStore } from '../../src/graph/store.js'

/** Reserve a local port for an isolated test server. */
async function unusedPort() {
  const server = createServer()
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = server.address().port
  await new Promise((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve()))
  )
  return port
}

/** Wait for an observable server or synchronization state. */
async function waitFor(check) {
  const deadline = Date.now() + 15000
  while (!check()) {
    if (Date.now() > deadline) throw new Error('Timed out waiting for map API test')
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
}

test('PRSM 4 map API reads and edits a synchronized native map', { timeout: 90000 }, async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'prsm4-map-api-'))
  const wsPort = await unusedPort()
  let apiPort = await unusedPort()
  while (apiPort === wsPort) apiPort = await unusedPort()
  const secrets = createHttpServer((request, response) => {
    request.resume()
    response.writeHead(200, { 'content-type': 'application/x-amz-json-1.1' })
    response.end(JSON.stringify({ SecretString: JSON.stringify({ BEDROCK_API_KEY: 'test-key' }) }))
  })
  await new Promise((resolve) => secrets.listen(0, '127.0.0.1', resolve))
  const wsServer = spawn(process.execPath, ['prsm4/ws-server/src/server.js'], {
    env: {
      ...process.env,
      HOST: '127.0.0.1',
      PORT: String(wsPort),
      YPERSISTENCE: dir,
      VERBOSE: '1',
    },
  })
  let wsOutput = ''
  wsServer.stdout.on('data', (data) => (wsOutput += data))
  wsServer.stderr.on('data', (data) => (wsOutput += data))
  const apiEnv = {
    ...process.env,
    HOST: '127.0.0.1',
    PORT: String(apiPort),
    NODE_ENV: 'dev',
    PRSM4_WEBSOCKET_URL: `ws://127.0.0.1:${wsPort}`,
    HELP_CACHE_LOCATION: path.join(dir, 'help.db'),
    AWS_ACCESS_KEY_ID: 'test-access-key',
    AWS_SECRET_ACCESS_KEY: 'test-secret-key',
    AWS_EC2_METADATA_DISABLED: 'true',
    AWS_IGNORE_CONFIGURED_ENDPOINT_URLS: 'false',
    AWS_ENDPOINT_URL_SECRETS_MANAGER: `http://127.0.0.1:${secrets.address().port}`,
  }
  delete apiEnv.AWS_PROFILE
  delete apiEnv.AWS_SESSION_TOKEN
  const apiServer = spawn(process.execPath, ['prsm4/api-server/src/api-server.mjs'], {
    env: apiEnv,
  })
  let apiOutput = ''
  apiServer.stdout.on('data', (data) => (apiOutput += data))
  apiServer.stderr.on('data', (data) => (apiOutput += data))
  const clients = []
  /** Connect an independent client to the test map. */
  async function connect() {
    const doc = new Y.Doc()
    const provider = new WebsocketProvider(`ws://127.0.0.1:${wsPort}`, 'prsm4API-TEST', doc, {
      WebSocketPolyfill: WebSocket,
      disableBc: true,
    })
    clients.push({ doc, provider })
    await waitFor(() => provider.synced)
    return doc
  }
  let previousRequest = 0
  /** Make an API request without triggering its rate limiter. */
  async function request(endpoint, method = 'GET', body) {
    const delay = 65 - (Date.now() - previousRequest)
    if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay))
    previousRequest = Date.now()
    const response = await fetch(`http://127.0.0.1:${apiPort}/api/map/${endpoint}`, {
      method,
      headers: { 'content-type': 'application/json' },
      ...(body && { body: JSON.stringify(body) }),
    })
    return { status: response.status, body: await response.json() }
  }
  try {
    await waitFor(
      () => wsOutput.includes('running at') && apiOutput.includes('Proxy server running')
    )
    const writer = await connect()
    const observer = await connect()
    const file = createDefaultMap()
    file.meta.title = 'API test map'
    file.nodes = [
      { id: 'a', label: 'First factor', x: 10, y: 20, style: 'group0' },
      { id: 'b', label: 'Second factor', x: 50, y: 60, style: 'group0' },
    ]
    file.edges = [{ id: 'ab', source: 'a', target: 'b', style: 'edge0', att1: 'strong' }]
    file.regions = [
      { id: 'collection', kind: 'collection', memberIds: ['a', 'b'], x: 10, y: 20, label: '' },
    ]
    const version = JSON.parse(await readFile('prsm4/package.json', 'utf8')).version
    const store = new MapStore(writer, version)
    store.loadFile(file)
    await waitFor(() => observer.getMap('regions').has('collection'))

    let result = await request('api-test')
    assert.equal(result.status, 200)
    assert.equal(result.body.title, 'API test map')
    assert.equal(result.body.version, version)
    assert.equal(result.body.schemaVersion, 2)
    assert.deepEqual(result.body.edges[0], { id: 'ab', source: 'a', target: 'b' })
    assert.equal(result.body.nodes[0].id, 'a')
    store.meta.delete('version')
    await waitFor(() => !observer.getMap('meta').has('version'))
    assert.equal((await request('API-TEST')).body.version, null)
    store.updateAppVersion()
    await waitFor(() => observer.getMap('meta').get('version') === version)
    assert.equal((await request('MISSING')).status, 404)
    result = await request('API-TEST/allFactorsAndLinks')
    assert.equal(result.body.factors.length, 2)
    assert.equal(result.body.links[0].source, 'a')
    assert.equal((await request('API-TEST/factor/a')).body.label, 'First factor')
    assert.equal((await request('API-TEST/link/ab')).body.target, 'b')
    assert.equal((await request('API-TEST/link/ab')).body.att1, 'strong')
    assert.ok((await request('API-TEST/styles')).body.some(([id]) => id === 'group0'))
    assert.equal((await request('API-TEST/styles/group0')).body[1].kind, 'node')

    result = await request('API-TEST', 'PATCH', {
      update: { title: 'Edited map', background: '#ffeecc' },
    })
    assert.equal(result.body.title, 'Edited map')
    result = await request('API-TEST/factor/c', 'POST', {
      spec: { label: 'Third factor', x: 25, y: 30 },
    })
    assert.equal(result.status, 200)
    assert.equal(result.body.style, 'group0')
    result = await request('API-TEST/factor/c', 'PATCH', {
      update: { label: 'Edited factor', overrides: { 'background-color': 'red' }, att1: 'test' },
    })
    assert.equal(result.body.overrides['background-color'], 'red')
    result = await request('API-TEST/link/bc', 'POST', { spec: { source: 'b', target: 'c' } })
    assert.equal(result.status, 200)
    result = await request('API-TEST/link/bc', 'PATCH', {
      update: { label: 'Edited link', target: 'a' },
    })
    assert.equal(result.body.target, 'a')
    result = await request('API-TEST/styles/group0', 'PATCH', {
      update: { css: { 'border-width': 3 } },
    })
    assert.equal(result.body[1].css['border-width'], 3)
    result = await request('API-TEST/styles/edge0', 'PATCH', {
      update: { css: { 'line-dash-pattern': [5, 3] } },
    })
    assert.deepEqual(result.body[1].css['line-dash-pattern'], [5, 3])
    result = await request('API-TEST/factor/c', 'PATCH', {
      update: { overrides: { 'border-width': 2, 'background-color': null } },
    })
    assert.deepEqual(result.body.overrides, { 'border-width': 2 })
    assert.equal(
      (await request('API-TEST/link/cb', 'POST', { spec: { source: 'c', target: 'b' } })).status,
      200
    )
    assert.equal((await request('API-TEST/link/cb', 'DELETE')).status, 200)
    await waitFor(() => observer.getMap('edges').get('bc')?.target === 'a')
    assert.equal(observer.getMap('meta').get('title'), 'Edited map')
    assert.equal(observer.getMap('nodes').get('c').label, 'Edited factor')
    const reconnected = await connect()
    assert.equal(reconnected.getMap('nodes').get('c').label, 'Edited factor')
    assert.equal(reconnected.getMap('styles').get('group0').css['border-width'], 3)

    assert.equal(
      (await request('API-TEST/link/duplicate', 'POST', { spec: { source: 'a', target: 'b' } }))
        .status,
      409
    )
    assert.equal(
      (await request('API-TEST/link/invalid', 'POST', { spec: { source: 'a', target: 'a' } }))
        .status,
      400
    )
    assert.equal(
      (await request('API-TEST/link/legacy', 'POST', { spec: { from: 'a', to: 'b' } })).status,
      400
    )
    assert.equal(
      (await request('API-TEST/factor/a', 'PATCH', { update: { id: 'other' } })).status,
      400
    )
    assert.equal(
      (await request('API-TEST/factor/c', 'PATCH', { update: { note: { ops: 'invalid' } } }))
        .status,
      400
    )
    assert.equal(
      (await request('API-TEST/factor/ab', 'POST', { spec: { label: 'Duplicate ID' } })).status,
      409
    )
    assert.equal((await request('API-TEST/factor/a', 'DELETE')).status, 200)
    await waitFor(() => !observer.getMap('nodes').has('a'))
    assert.equal(observer.getMap('edges').size, 0)
    assert.deepEqual(observer.getMap('regions').get('collection').memberIds, ['b'])
    assert.equal((await request('API-TEST/factor/a')).status, 404)
    assert.equal((await request('API-TEST/factor/b', 'DELETE')).status, 200)
    await waitFor(() => !observer.getMap('regions').has('collection'))
    writer.getMap('meta').set('viewOnly', true)
    await waitFor(() => observer.getMap('meta').get('viewOnly'))
    assert.equal(
      (await request('API-TEST/factor/c', 'PATCH', { update: { label: 'Denied' } })).status,
      403
    )
    assert.equal(observer.getMap('nodes').get('c').label, 'Edited factor')
  } catch (error) {
    throw new Error(`${error.message}\nWebSocket server:\n${wsOutput}\nAPI server:\n${apiOutput}`, {
      cause: error,
    })
  } finally {
    for (const { doc, provider } of clients) {
      provider.destroy()
      doc.destroy()
    }
    for (const child of [apiServer, wsServer]) {
      if (child.exitCode === null && child.signalCode === null) {
        child.kill('SIGTERM')
        await new Promise((resolve) => child.once('exit', resolve))
      }
    }
    await new Promise((resolve) => secrets.close(resolve))
    await rm(dir, { recursive: true, force: true })
  }
})
