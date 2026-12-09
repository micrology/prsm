import test from 'node:test'
import assert from 'node:assert/strict'
import { sanitizeNoteContents } from '../../src/shared/quill-safe.js'

test('sanitizeNoteContents drops video embeds and keeps text and safe links', () => {
  const cleaned = sanitizeNoteContents({
    ops: [
      { insert: 'Hello ' },
      { insert: 'world', attributes: { bold: true, link: 'https://example.com' } },
      { insert: { video: 'https://evil.example/embed' } },
      { insert: { image: 'javascript:alert(1)' } },
      { insert: { image: 'https://cdn.example/a.png' } },
      { insert: '\n', attributes: { onclick: 'x' } },
    ],
  })
  assert.deepEqual(cleaned.ops, [
    { insert: 'Hello ' },
    { insert: 'world', attributes: { bold: true, link: 'https://example.com' } },
    { insert: { image: 'https://cdn.example/a.png' } },
    { insert: '\n' },
  ])
})

test('sanitizeNoteContents leaves plain strings unchanged', () => {
  assert.equal(sanitizeNoteContents('plain'), 'plain')
  assert.equal(sanitizeNoteContents(null), null)
})
