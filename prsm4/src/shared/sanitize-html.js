/*********************************************************************************************
PRSM Participatory System Mapper

Copyright (c) [2022] Nigel Gilbert email: prsm@prsm.uk
This software is licenced under the PolyForm Noncommercial License 1.0.0
<https://polyformproject.org/licenses/noncommercial/1.0.0>
See the file LICENSE.md for details.

Sanitize untrusted HTML with DOMPurify when a browser window is available.
********************************************************************************************/

import createDOMPurify from 'dompurify'

/**
 * Sanitize HTML for insertion into the DOM.
 * Falls back to stripping tags when DOMPurify has no window (unit tests).
 * @param {string} html Raw HTML.
 * @param {object} [config] DOMPurify config.
 * @returns {string} Safe HTML or plain text.
 */
export function sanitizeHtml(html, config) {
  const raw = String(html ?? '')
  const root = typeof window !== 'undefined' ? window : globalThis
  const purify =
    typeof createDOMPurify === 'function' && !createDOMPurify.sanitize
      ? createDOMPurify(root)
      : createDOMPurify
  if (purify?.isSupported && typeof purify.sanitize === 'function') {
    return purify.sanitize(raw, config)
  }
  return raw.replace(/<[^>]*>/g, '')
}
