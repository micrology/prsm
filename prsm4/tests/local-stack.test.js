import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { cp, mkdir, mkdtemp, readFile, rm, symlink } from 'node:fs/promises'
import { createServer as createHttpServer } from 'node:http'
import { createServer as createHttp2Server } from 'node:http2'
import { createServer } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { promisify } from 'node:util'
import { pathToFileURL } from 'node:url'
import * as Y from 'yjs'
import { WebsocketProvider } from 'y-websocket'
import WebSocket from 'ws'
import { closeHelpCache, initHelpCache, putCachedHelp } from '../api-server/src/help-cache.mjs'
import { MapStore } from '../src/graph/store.js'

globalThis.window = {}
const { generateElementNote, generateOverview } = await import('../src/app/ai.js')
const { requestHelp } = await import('../src/app/aiasst.js')

const exec = promisify(execFile)
const root = path.resolve('.')

/** Create a separate build tree so tests do not alter a running development stack. */
async function createTestProject(dir) {
  const project = path.join(dir, 'project')
  await mkdir(project)
  await cp(path.join(root, 'prsm4'), path.join(project, 'prsm4'), {
    recursive: true,
    filter: (source) =>
      ![
        path.join(root, 'prsm4', 'node_modules'),
        path.join(root, 'prsm4', 'api-server', 'node_modules'),
        path.join(root, 'prsm4', 'doc', 'help4', 'node_modules'),
        path.join(root, 'prsm4', 'doc', 'jsdoc4'),
        path.join(root, 'prsm4', '.parcel-cache'),
        path.join(root, 'prsm4', 'dist'),
      ].includes(source),
  })
  await cp(path.join(root, 'utils'), path.join(project, 'utils'), { recursive: true })
  await symlink(
    path.join(root, 'prsm4/node_modules'),
    path.join(project, 'prsm4/node_modules'),
    'dir'
  )
  await symlink(
    path.join(root, 'prsm4/api-server/node_modules'),
    path.join(project, 'prsm4/api-server/node_modules'),
    'dir'
  )
  return project
}

async function unusedPort() {
  const server = createServer()
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = server.address().port
  await new Promise((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve()))
  )
  return port
}

async function waitFor(check) {
  const deadline = Date.now() + 10000
  while (!check()) {
    if (Date.now() > deadline) throw new Error('Timed out waiting for Yjs synchronization')
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
}

async function connect(port) {
  const doc = new Y.Doc()
  const provider = new WebsocketProvider(`ws://localhost:${port}`, 'prsm4LOCAL-TEST', doc, {
    WebSocketPolyfill: WebSocket,
  })
  try {
    await waitFor(() => provider.synced)
    return { doc, provider }
  } catch (error) {
    provider.destroy()
    doc.destroy()
    throw error
  }
}

test(
  'local stack serves the app, persists rooms, handles conflicts and stops',
  { timeout: 240000 },
  async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'prsm4-local-test-'))
    const project = await createTestProject(dir)
    const launcher = path.join(project, 'utils/prsm4-local.mjs')
    const httpPort = await unusedPort()
    let wsPort = await unusedPort()
    while (wsPort === httpPort) wsPort = await unusedPort()
    let apiPort = await unusedPort()
    while (apiPort === httpPort || apiPort === wsPort) apiPort = await unusedPort()
    const bedrockRequests = []
    const retrievalRequests = []
    const retrieval = createHttp2Server()
    retrieval.on('stream', (stream) => {
      let body = ''
      stream.on('data', (chunk) => (body += chunk))
      stream.on('end', () => {
        retrievalRequests.push(JSON.parse(body))
        stream.respond({ ':status': 200, 'content-type': 'application/json' })
        stream.end(
          JSON.stringify({
            retrievalResults: [
              {
                content: { type: 'TEXT', text: 'Use the Add factor button.' },
                location: { type: 'S3', s3Location: { uri: 's3://test/manual.md' } },
              },
            ],
          })
        )
      })
    })
    await new Promise((resolve) => retrieval.listen(0, '127.0.0.1', resolve))
    const secrets = createHttpServer(async (request, response) => {
      if (request.url === '/bedrock-test') {
        let body = ''
        for await (const chunk of request) body += chunk
        const payload = JSON.parse(body)
        bedrockRequests.push(payload)
        const text = payload.outputConfig
          ? JSON.stringify({
              answer_markdown: 'Mock help answer',
              used_source_indexes: [0],
              outcome: 'ok',
            })
          : 'Mock AI answer'
        response.writeHead(200, { 'content-type': 'application/json' })
        response.end(JSON.stringify({ output: { message: { content: [{ text }] } } }))
        return
      }
      request.resume()
      response.writeHead(200, { 'content-type': 'application/x-amz-json-1.1' })
      response.end(
        JSON.stringify({ SecretString: JSON.stringify({ BEDROCK_API_KEY: 'test-key' }) })
      )
    })
    await new Promise((resolve) => secrets.listen(0, '127.0.0.1', resolve))
    const env = {
      ...process.env,
      PRSM4_LOCAL_DIR: path.join(dir, 'state'),
      PRSM4_DB_DIR: path.join(dir, 'db'),
      PRSM4_HTTP_PORT: String(httpPort),
      PRSM4_WS_PORT: String(wsPort),
      PRSM4_API_PORT: String(apiPort),
      HELP_CACHE_LOCATION: path.join(dir, 'help.db'),
      DONT_CACHE_HELP: 'false',
      AWS_ACCESS_KEY_ID: 'test-access-key',
      AWS_SECRET_ACCESS_KEY: 'test-secret-key',
      AWS_EC2_METADATA_DISABLED: 'true',
      AWS_IGNORE_CONFIGURED_ENDPOINT_URLS: 'false',
      AWS_ENDPOINT_URL: `http://127.0.0.1:${secrets.address().port}`,
      AWS_ENDPOINT_URL_SECRETS_MANAGER: `http://127.0.0.1:${secrets.address().port}`,
      AWS_ENDPOINT_URL_BEDROCK_AGENT_RUNTIME: `http://127.0.0.1:${retrieval.address().port}`,
      TEST_BEDROCK_URL: `http://127.0.0.1:${secrets.address().port}/bedrock-test`,
      NODE_OPTIONS: `${process.env.NODE_OPTIONS || ''} --import=${
        pathToFileURL(path.join(project, 'prsm4/tests/fixtures/mock-bedrock.mjs')).href
      }`,
    }
    delete env.AWS_PROFILE
    delete env.AWS_SESSION_TOKEN
    const run = (action, options = {}) =>
      exec(process.execPath, [launcher, action], { cwd: project, env, ...options })
    const clients = []
    try {
      await initHelpCache({ path: env.HELP_CACHE_LOCATION })
      assert.equal(
        await putCachedHelp({
          question: 'test question',
          response: 'Cached answer',
          outcome: 'ok',
        }),
        true
      )
      await closeHelpCache()
      try {
        await run('start')
      } catch (error) {
        const log = await readFile(path.join(env.PRSM4_LOCAL_DIR, 'stack.log'), 'utf8')
        throw new Error(`Local stack startup failed: ${error.message}\n${log}`, { cause: error })
      }
      await assert.rejects(run('start'), /state already exists/)
      const url = `http://127.0.0.1:${httpPort}`
      const redirect = await fetch(`${url}/prsm4.html`, { redirect: 'manual' })
      assert.equal(redirect.status, 302)
      assert.equal(
        new URL(redirect.headers.get('location'), url).searchParams.get('ws'),
        `ws://localhost:${wsPort}`
      )
      assert.equal(new URL(redirect.headers.get('location'), url).searchParams.get('localApi'), '1')
      const withWebsocket = await fetch(`${url}/prsm4.html?ws=ws%3A%2F%2Fexample.com`, {
        redirect: 'manual',
      })
      assert.equal(
        new URL(withWebsocket.headers.get('location'), url).searchParams.get('localApi'),
        '1'
      )
      assert.equal(
        new URL(withWebsocket.headers.get('location'), url).searchParams.get('ws'),
        'ws://example.com'
      )
      const html = await fetch(`${url}${redirect.headers.get('location')}`)
      assert.equal(html.status, 200)
      const script = (await html.text()).match(/<script type="module" src="([^"]+)"/)[1]
      assert.match((await fetch(new URL(script, url))).headers.get('content-type'), /javascript/)
      assert.equal((await fetch(`${url}/dist4/whatsnew.html`)).status, 200)
      const manual = await fetch(`${url}/doc/help4/doc_build/manual/Introduction.html`)
      assert.equal(manual.status, 200)
      assert.match(await manual.text(), /PRSM 4/)
      for (const page of ['Introduction', 'Advanced/API', 'Additional%20help']) {
        const response = await fetch(`${url}/doc/help4/doc_build/manual/${page}?reload=1`)
        assert.equal(response.status, 200)
        assert.match(response.headers.get('content-type'), /text\/html/)
      }
      assert.equal(
        (await fetch(`${url}/doc/help4/doc_build/manual/Introduction`, { method: 'HEAD' })).status,
        200
      )
      assert.equal((await fetch(`${url}/doc/help4/doc_build/manual/Introduction.md`)).status, 200)
      assert.equal((await fetch(`${url}/doc/help4/doc_build/manual/does-not-exist`)).status, 404)
      assert.equal((await fetch(`${url}/__prsm4_local`, { method: 'POST' })).status, 403)
      assert.equal((await fetch(`${url}/not-a-file`)).status, 404)
      const helpRequest = {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: url },
        body: JSON.stringify({
          messages: [{ role: 'user', content: [{ text: 'test question' }] }],
          room: 'ABC-DEF-GHI-JKL',
        }),
      }
      const answer = await fetch(`${url}/api/helpAssistant`, helpRequest)
      assert.equal(answer.status, 200)
      assert.equal((await answer.json()).response, 'Cached answer')
      const invalid = await fetch(`${url}/api/helpAssistant`, {
        ...helpRequest,
        body: JSON.stringify({ messages: [{ role: 'user', content: [{ text: '' }] }] }),
      })
      assert.equal(invalid.status, 400)
      assert.equal((await invalid.json()).error, 'Message is required')
      assert.equal(
        (
          await fetch(`${url}/api/helpAssistant`, {
            ...helpRequest,
            headers: { ...helpRequest.headers, origin: 'https://example.com' },
          })
        ).status,
        403
      )
      const chatRequest = {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: url },
        body: JSON.stringify({ message: '' }),
      }
      const chat = await fetch(`${url}/api/chat/ABC-DEF-GHI-JKL`, chatRequest)
      assert.equal(chat.status, 400)
      assert.equal((await chat.json()).error, 'Message is required')
      assert.equal(
        (
          await fetch(`${url}/api/chat/ABC-DEF-GHI-JKL`, {
            ...chatRequest,
            headers: { ...chatRequest.headers, origin: 'https://example.com' },
          })
        ).status,
        403
      )
      assert.equal((await fetch(`${url}/api/chat/ABC-DEF-GHI-JKL`)).status, 405)
      const liveHelp = await requestHelp(
        url,
        [{ role: 'user', content: [{ text: 'How do I add a factor?' }] }],
        'ABC-DEF-GHI-JKL'
      )
      assert.equal(liveHelp.response, 'Mock help answer')
      assert.deepEqual(liveHelp.sources, [])
      assert.equal(retrievalRequests[0].retrievalQuery.text, 'how do i add a factor?')
      assert.match(bedrockRequests[0].system[0].text, /Use the Add factor button/)

      const a = await connect(wsPort)
      const b = await connect(wsPort)
      clients.push(a, b)
      a.doc.transact(() => {
        a.doc.getMap('meta').set('test', 'persisted')
        a.doc.getMap('meta').set('schemaVersion', 2)
        a.doc.getMap('meta').set('title', 'Local API map')
      })
      await waitFor(() => b.doc.getMap('meta').get('test') === 'persisted')
      const mapResponse = await fetch(`http://127.0.0.1:${apiPort}/api/map/LOCAL-TEST`)
      assert.equal(mapResponse.status, 200)
      assert.equal((await mapResponse.json()).title, 'Local API map')
      for (const client of clients.splice(0)) {
        client.provider.destroy()
        client.doc.destroy()
      }
      await run('stop')
      await assert.rejects(fetch(`${url}/prsm4.html`))
      await assert.rejects(fetch(`http://127.0.0.1:${apiPort}/api/helpAssistant`))
      await run('start')
      const reopened = await connect(wsPort)
      clients.push(reopened)
      assert.equal(reopened.doc.getMap('meta').get('test'), 'persisted')

      const store = new MapStore()
      try {
        store.loadFile({
          meta: { title: 'Test map' },
          styles: {},
          nodes: [
            { id: 'a', label: 'Apple' },
            { id: 'b', label: 'Orange' },
          ],
          edges: [{ id: 'e', source: 'a', target: 'b' }],
        })
        const options = { store, baseUrl: url, room: 'ABC-DEF-GHI-JKL', isReadOnly: () => false }
        await generateElementNote({ ...options, kind: 'nodes', id: 'a', noteText: '' })
        await generateElementNote({ ...options, kind: 'edges', id: 'e', noteText: '' })
        await generateOverview(options)
        assert.match(JSON.stringify(store.nodes.get('a').note), /Mock AI answer/)
        assert.match(JSON.stringify(store.edges.get('e').note), /Mock AI answer/)
        assert.match(JSON.stringify(store.meta.get('description').text), /Mock AI answer/)
        assert.match(bedrockRequests[1].messages[0].content[0].text, /Explain Apple/)
        assert.match(bedrockRequests[2].messages[0].content[0].text, /from Apple to Orange/)
        assert.match(bedrockRequests[3].messages[0].content[0].text, /Apple causes Orange/)
        const help = await requestHelp(
          url,
          [{ role: 'user', content: [{ text: 'test question' }] }],
          options.room
        )
        assert.equal(help.response, 'Cached answer')
        assert.equal(bedrockRequests.length, 4)
      } finally {
        store.doc.destroy()
      }

      const conflictEnv = { ...env, PRSM4_LOCAL_DIR: path.join(dir, 'conflict') }
      await assert.rejects(run('start', { env: conflictEnv }), /startup failed/)
      await assert.rejects(readFile(path.join(dir, 'conflict', 'state.json')), { code: 'ENOENT' })
      assert.equal((await fetch(`${url}/prsm4.html`)).status, 200)
      let conflictHttpPort = await unusedPort()
      while ([httpPort, wsPort, apiPort].includes(conflictHttpPort)) {
        conflictHttpPort = await unusedPort()
      }
      let conflictWsPort = await unusedPort()
      while ([httpPort, wsPort, apiPort, conflictHttpPort].includes(conflictWsPort)) {
        conflictWsPort = await unusedPort()
      }
      const apiConflictEnv = {
        ...env,
        PRSM4_LOCAL_DIR: path.join(dir, 'api-conflict'),
        PRSM4_DB_DIR: path.join(dir, 'api-conflict-db'),
        PRSM4_HTTP_PORT: String(conflictHttpPort),
        PRSM4_WS_PORT: String(conflictWsPort),
        HELP_CACHE_LOCATION: path.join(dir, 'api-conflict-help.db'),
      }
      await assert.rejects(run('start', { env: apiConflictEnv }), /startup failed/)
      await assert.rejects(readFile(path.join(dir, 'api-conflict', 'state.json')), {
        code: 'ENOENT',
      })
      assert.match(
        await readFile(path.join(dir, 'api-conflict', 'stack.log'), 'utf8'),
        /EADDRINUSE/
      )
      assert.equal((await fetch(`${url}/api/helpAssistant`, helpRequest)).status, 200)
      await assert.rejects(fetch(`http://127.0.0.1:${conflictHttpPort}/prsm4.html`))
    } finally {
      for (const client of clients) {
        client.provider.destroy()
        client.doc.destroy()
      }
      await closeHelpCache()
      await run('stop')
      await new Promise((resolve, reject) =>
        secrets.close((error) => (error ? reject(error) : resolve()))
      )
      await new Promise((resolve, reject) =>
        retrieval.close((error) => (error ? reject(error) : resolve()))
      )
      await rm(dir, { recursive: true, force: true })
    }
  }
)
