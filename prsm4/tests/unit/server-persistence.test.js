import { test } from 'node:test'
import assert from 'node:assert/strict'
import { LeveldbPersistence } from '../../ws-server/src/y-leveldb.js'

test('database errors reach the caller without blocking later operations', async () => {
  class FailingDatabase {
    /** Simulate a failed database read. */
    async get() {
      throw new Error('disk read failed')
    }

    /** Simulate a successful write after the failure. */
    async put() {}
  }
  const persistence = new LeveldbPersistence('unused', { Level: FailingDatabase })
  await assert.rejects(persistence.getMeta('room', 'key'), /disk read failed/)
  await assert.doesNotReject(persistence.setMeta('room', 'key', 'value'))
})
