/*********************************************************************************************
PRSM Participatory System Mapper

Copyright (c) [2022] Nigel Gilbert email: prsm@prsm.uk
This software is licenced under the PolyForm Noncommercial License 1.0.0
<https://polyformproject.org/licenses/noncommercial/1.0.0>
See the file LICENSE.md for details.

Hardens Quill against stored embeds and untrusted note deltas.
********************************************************************************************/

/** Attribute names allowed on note ops (matches PRSM toolbars). */
const ALLOWED_ATTRIBUTES = new Set([
  'align',
  'background',
  'blockquote',
  'bold',
  'code',
  'code-block',
  'color',
  'direction',
  'font',
  'header',
  'indent',
  'italic',
  'link',
  'list',
  'script',
  'size',
  'strike',
  'underline',
])

/** Embed insert keys allowed in note ops (video is intentionally excluded). */
const ALLOWED_EMBEDS = new Set(['image'])

let quillSecured = false

/**
 * Check whether a URL is safe for note links or image embeds.
 * @param {string} url Candidate URL.
 * @returns {boolean} Whether the URL may be kept.
 */
function isSafeUrl(url) {
  if (typeof url !== 'string' || !url.trim()) return false
  if (/^data:image\//i.test(url)) return true
  try {
    const parsed = new URL(url, 'https://prsm.invalid')
    return ['http:', 'https:', 'mailto:', 'tel:'].includes(parsed.protocol)
  } catch {
    return false
  }
}

/**
 * Replace Quill's default video blot so stored video ops cannot create iframes.
 * Call once before constructing any editor.
 * @param {typeof import('quill').default} Quill Quill constructor.
 * @returns {void}
 */
export function secureQuill(Quill) {
  if (quillSecured) return
  quillSecured = true
  try {
    const Video = Quill.import('formats/video')
    /**
     * Inert stand-in for the default video embed (no iframe).
     */
    class BlockedVideo extends Video {
      /**
       * Create a non-iframe placeholder node.
       * @returns {HTMLElement} Harmless placeholder.
       */
      static create() {
        const node = document.createElement('span')
        node.setAttribute('class', 'ql-video-blocked')
        node.setAttribute('hidden', '')
        return node
      }

      /**
       * Do not persist a video URL from the placeholder.
       * @returns {string} Empty value.
       */
      static value() {
        return ''
      }
    }
    Quill.register(BlockedVideo, true)
  } catch (error) {
    console.error('Could not block Quill video embeds:', error)
  }
}

/**
 * Sanitize a Quill note delta (or leave plain strings alone).
 * Drops video embeds and unknown attributes/ops; allowlists link/image URLs.
 * @param {object|string|null|undefined} note Note from the store or a window message.
 * @returns {object|string|null|undefined} Sanitized note in the same shape.
 */
export function sanitizeNoteContents(note) {
  if (note == null || typeof note === 'string') return note
  if (typeof note !== 'object' || !Array.isArray(note.ops)) return { ops: [{ insert: '\n' }] }

  const ops = []
  for (const op of note.ops) {
    if (!op || typeof op !== 'object') continue
    const next = {}

    if (typeof op.insert === 'string') {
      next.insert = op.insert
    } else if (op.insert && typeof op.insert === 'object') {
      const keys = Object.keys(op.insert)
      if (keys.length !== 1 || !ALLOWED_EMBEDS.has(keys[0])) continue
      const value = op.insert[keys[0]]
      if (typeof value !== 'string' || !isSafeUrl(value)) continue
      next.insert = { [keys[0]]: value }
    } else {
      continue
    }

    if (op.attributes && typeof op.attributes === 'object') {
      const attributes = {}
      for (const [key, value] of Object.entries(op.attributes)) {
        if (!ALLOWED_ATTRIBUTES.has(key)) continue
        if (key === 'link') {
          if (typeof value === 'string' && isSafeUrl(value)) attributes.link = value
          continue
        }
        attributes[key] = value
      }
      if (Object.keys(attributes).length) next.attributes = attributes
    }

    ops.push(next)
  }

  if (!ops.length) ops.push({ insert: '\n' })
  return { ops }
}
