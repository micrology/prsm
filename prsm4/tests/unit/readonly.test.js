import test from 'node:test'
import assert from 'node:assert/strict'
import * as Y from 'yjs'
import { MapStore } from '../../src/graph/store.js'
import {
  ensureRoom,
  generateRoom,
  roomFromUrl,
  serverUrl,
  setServerParameter,
} from '../../src/app/room.js'
import { Share } from '../../src/app/share.js'
import { Rooms } from '../../src/app/rooms.js'
import QRCode from 'qrcode'

test('PRSM 4 uses its own production and local collaboration servers', () => {
  assert.equal(serverUrl(new URL('https://prsm.uk/prsm4.html')), 'wss://prsm.uk/wss4')
  assert.equal(serverUrl(new URL('http://localhost:4174/prsm4.html')), 'ws://localhost:1235')
  assert.equal(
    serverUrl(new URL('https://prsm.uk/prsm4.html?ws=ws%3A%2F%2Fexample.test')),
    'ws://example.test'
  )
})

test('generated URLs omit only the destination page’s default collaboration server', () => {
  for (const [page, server, expected] of [
    ['https://prsm.uk/prsm4.html', 'wss://prsm.uk/wss4/', null],
    ['http://localhost:4174/prsm4.html', 'ws://localhost:1235', null],
    ['https://prsm.uk/prsm4.html', 'wss://example.test/custom', 'wss://example.test/custom'],
    ['http://localhost:4174/prsm4.html', 'wss://prsm.uk/wss4', 'wss://prsm.uk/wss4'],
    ['https://prsm.uk/prsm4.html', 'ws://localhost:1235', 'ws://localhost:1235'],
  ]) {
    const url = new URL(`${page}?room=ROOM&ws=old`)
    setServerParameter(url, server)
    assert.equal(url.searchParams.get('ws'), expected)
    assert.equal(serverUrl(url).replace(/\/+$/, ''), server.replace(/\/+$/, ''))
    assert.equal(url.searchParams.get('room'), 'ROOM')
  }
})

test('share, data view and project navigation preserve only necessary server overrides', async (t) => {
  const originals = new Map(
    ['document', 'window', 'location'].map((name) => [
      name,
      Object.getOwnPropertyDescriptor(globalThis, name),
    ])
  )
  const originalQr = QRCode.toDataURL
  t.after(() => {
    QRCode.toDataURL = originalQr
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor)
      else delete globalThis[name]
    }
  })
  const elements = new Map()
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      getElementById(id) {
        if (!elements.has(id)) {
          elements.set(id, { classList: { remove() {} }, removeAttribute() {} })
        }
        return elements.get(id)
      },
    },
  })
  QRCode.toDataURL = async () => 'data:image/png;base64,test'
  const dialog = {
    open: false,
    showModal() {
      this.open = true
    },
    close() {
      this.open = false
    },
  }
  const share = { store: { meta: new Map() }, dialog }
  for (const [page, server, expected] of [
    [
      'https://prsm.uk/prsm4.html?room=ROOM&ws=wss%3A%2F%2Fprsm.uk%2Fwss4',
      'wss://prsm.uk/wss4',
      null,
    ],
    [
      'http://localhost:4174/prsm4.html?room=ROOM&ws=wss%3A%2F%2Fprsm.uk%2Fwss4',
      'wss://prsm.uk/wss4',
      'wss://prsm.uk/wss4',
    ],
  ]) {
    let opened
    let navigated
    const location = { href: page, assign: (url) => (navigated = url) }
    Object.defineProperty(globalThis, 'location', { configurable: true, value: location })
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: {
        location,
        open: (url) => {
          opened = url
          return {}
        },
      },
    })
    await Share.prototype.open.call(share)
    assert.equal(new URL(elements.get('text-to-copy').value).searchParams.get('ws'), expected)
    Share.prototype.openTable.call(share)
    assert.equal(new URL(opened).searchParams.get('ws'), expected)
    Rooms.prototype.navigate.call(
      { current: () => ({ room: 'ROOM', server }), store: { nodes: new Map() } },
      { room: 'OTHER', server }
    )
    assert.equal(navigated.searchParams.get('ws'), expected)
    assert.equal(navigated.searchParams.get('room'), 'OTHER')
  }
})

test('generated rooms use the conventional format without rejecting supplied room names', () => {
  for (let i = 0; i < 1000; i++) {
    assert.match(generateRoom(), /^[A-Z]{3}(?:-[A-Z]{3}){3}$/)
  }
  assert.equal(roomFromUrl(new URL('https://example.test/?room=custom-123')), 'CUSTOM-123')
})

test('new rooms replace the current URL without losing parameters, fragment or history state', () => {
  const url = new URL('https://example.test/prsm4.html?ws=wss%3A%2F%2Fexample.test&x=a%3Db#map')
  const state = { previous: 'value' }
  const calls = []
  const history = { state, replaceState: (...args) => calls.push(args) }
  const room = ensureRoom(url, history)
  assert.match(room, /^[A-Z]{3}(?:-[A-Z]{3}){3}$/)
  assert.equal(url.searchParams.get('room'), room)
  assert.equal(url.searchParams.get('ws'), 'wss://example.test')
  assert.equal(url.searchParams.get('x'), 'a=b')
  assert.equal(url.hash, '#map')
  assert.deepEqual(calls, [[state, '', url]])
})

test('existing room URLs do not change the current history entry', () => {
  const url = new URL('https://example.test/prsm4.html?room=custom-123#map')
  const history = { replaceState: () => assert.fail('Unexpected history update') }
  assert.equal(ensureRoom(url, history), 'CUSTOM-123')
  assert.equal(url.href, 'https://example.test/prsm4.html?room=custom-123#map')
})

test('view-only stores reject local edits while accepting remote updates', () => {
  const source = new MapStore()
  source.loadFile({
    meta: { viewOnly: true },
    nodes: [{ id: 'a', label: 'Original' }],
    edges: [],
    styles: { group0: { kind: 'node', css: {} } },
  })
  assert.throws(() => source.update('nodes', 'a', { label: 'Changed' }), /read-only/)
  assert.throws(() => source.loadFile(source.toFile()), /read-only/)
  assert.throws(() => source.undo(), /read-only/)
  assert.throws(() => source.redo(), /read-only/)
  const remote = new Y.Doc()
  Y.applyUpdate(remote, Y.encodeStateAsUpdate(source.doc))
  remote.getMap('nodes').set('a', { label: 'Remote change' })
  Y.applyUpdate(source.doc, Y.encodeStateAsUpdate(remote))
  assert.equal(source.nodes.get('a').label, 'Remote change')
  source.doc.destroy()
  remote.destroy()
})
