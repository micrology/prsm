import test from 'node:test'
import assert from 'node:assert/strict'
import * as Y from 'yjs'
import * as encoding from 'lib0/encoding'
import * as decoding from 'lib0/decoding'
import * as syncProtocol from 'y-protocols/sync'
import {
  isReadOnlyDoc,
  readSyncMessageRespectingReadOnly,
} from '../../ws-server/src/utils.js'

/**
 * Build an outer websocket sync frame wrapping an inner y-protocols message.
 * @param {(encoder: encoding.Encoder) => void} writeInner Inner sync payload writer.
 * @returns {decoding.Decoder} Decoder positioned after the outer messageSync type.
 */
function decoderAfterOuterSync(writeInner) {
  const outer = encoding.createEncoder()
  encoding.writeVarUint(outer, 0) // messageSync
  writeInner(outer)
  const full = decoding.createDecoder(encoding.toUint8Array(outer))
  decoding.readVarUint(full) // consume outer type
  return full
}

test('isReadOnlyDoc follows meta.viewOnly', () => {
  const doc = new Y.Doc()
  assert.equal(isReadOnlyDoc(doc), false)
  doc.getMap('meta').set('viewOnly', true)
  assert.equal(isReadOnlyDoc(doc), true)
  doc.destroy()
})

test('read-only rooms still answer SyncStep1 with current state', () => {
  const doc = new Y.Doc()
  doc.getMap('meta').set('viewOnly', true)
  doc.getMap('nodes').set('a', { label: 'Visible' })

  const client = new Y.Doc()
  const reply = encoding.createEncoder()
  const decoder = decoderAfterOuterSync((enc) => {
    syncProtocol.writeSyncStep1(enc, client)
  })
  const type = readSyncMessageRespectingReadOnly(decoder, reply, doc, 'test')
  assert.equal(type, syncProtocol.messageYjsSyncStep1)
  assert.ok(encoding.length(reply) > 0)

  // Apply the SyncStep2 body from the reply onto the client.
  const replyDecoder = decoding.createDecoder(encoding.toUint8Array(reply))
  assert.equal(decoding.readVarUint(replyDecoder), syncProtocol.messageYjsSyncStep2)
  Y.applyUpdate(client, decoding.readVarUint8Array(replyDecoder))
  assert.deepEqual(client.getMap('nodes').get('a'), { label: 'Visible' })
  assert.equal(client.getMap('meta').get('viewOnly'), true)

  doc.destroy()
  client.destroy()
})

test('read-only rooms drop client SyncStep2 and Update writes', () => {
  const doc = new Y.Doc()
  doc.getMap('meta').set('viewOnly', true)
  doc.getMap('nodes').set('a', { label: 'Original' })

  const attacker = new Y.Doc()
  Y.applyUpdate(attacker, Y.encodeStateAsUpdate(doc))
  attacker.getMap('nodes').set('a', { label: 'Hacked' })
  const maliciousUpdate = Y.encodeStateAsUpdate(attacker, Y.encodeStateVector(doc))

  for (const writeInner of [
    /** @param {encoding.Encoder} enc */
    (enc) => {
      encoding.writeVarUint(enc, syncProtocol.messageYjsUpdate)
      encoding.writeVarUint8Array(enc, maliciousUpdate)
    },
    /** @param {encoding.Encoder} enc */
    (enc) => {
      encoding.writeVarUint(enc, syncProtocol.messageYjsSyncStep2)
      encoding.writeVarUint8Array(enc, maliciousUpdate)
    },
  ]) {
    const reply = encoding.createEncoder()
    const decoder = decoderAfterOuterSync(writeInner)
    readSyncMessageRespectingReadOnly(decoder, reply, doc, 'attacker')
    assert.deepEqual(doc.getMap('nodes').get('a'), { label: 'Original' })
    assert.equal(encoding.length(reply), 0)
  }

  doc.destroy()
  attacker.destroy()
})

test('writable rooms still accept client updates', () => {
  const doc = new Y.Doc()
  doc.getMap('nodes').set('a', { label: 'Original' })

  const peer = new Y.Doc()
  Y.applyUpdate(peer, Y.encodeStateAsUpdate(doc))
  peer.getMap('nodes').set('a', { label: 'Edited' })
  const update = Y.encodeStateAsUpdate(peer, Y.encodeStateVector(doc))

  const reply = encoding.createEncoder()
  const decoder = decoderAfterOuterSync((enc) => {
    encoding.writeVarUint(enc, syncProtocol.messageYjsUpdate)
    encoding.writeVarUint8Array(enc, update)
  })
  readSyncMessageRespectingReadOnly(decoder, reply, doc, 'peer')
  assert.deepEqual(doc.getMap('nodes').get('a'), { label: 'Edited' })

  doc.destroy()
  peer.destroy()
})
