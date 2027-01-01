/*********************************************************************************************

PRSM Participatory System Mapper

Copyright (c) [2022] Nigel Gilbert email: prsm@prsm.uk
This software is licenced under the PolyForm Noncommercial License 1.0.0
<https://polyformproject.org/licenses/noncommercial/1.0.0>
See the file LICENSE.md for details.

Opens files dragged from the desktop and dropped on an element.
********************************************************************************************/

// Quill handles drops on its editors itself, to insert images
const OWN_DROP_TARGETS = '.ql-editor[contenteditable="true"]'

/**
 * Refuse files dragged anywhere that does not accept them, so that the browser
 * does not open them itself.
 * @param {EventTarget} page Usually the window.
 * @returns {void}
 */
export function refuseStrayFiles(page) {
  /**
   * Refuse a file drag that nothing else has claimed.
   * @param {DragEvent} event
   * @returns {void}
   */
  const refuse = (event) => {
    if (event.defaultPrevented || !event.dataTransfer.types.includes('Files')) return
    // the target may be a text node, which has no closest()
    const element = event.target.closest ? event.target : event.target.parentElement
    if (element?.closest(OWN_DROP_TARGETS)) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'none'
  }
  for (const type of ['dragenter', 'dragover', 'drop']) page.addEventListener(type, refuse)
}

/**
 * Accept a file dropped on an element. Other kinds of drag are left alone.
 * @param {EventTarget} target Element that receives dropped files.
 * @param {object} options
 * @param {() => boolean} options.canOpen Whether a file may be opened at present.
 * @param {(file: File) => void} options.onFile Called with the first dropped file.
 * @returns {void}
 */
export function bindFileDrop(target, { canOpen, onFile }) {
  /**
   * Stop the browser from opening a dragged file itself, and show whether it can be dropped.
   * @param {DragEvent} event
   * @returns {void}
   */
  const accept = (event) => {
    if (!event.dataTransfer.types.includes('Files')) return
    event.preventDefault()
    event.dataTransfer.dropEffect = canOpen() ? 'copy' : 'none'
  }
  target.addEventListener('dragenter', accept)
  target.addEventListener('dragover', accept)
  target.addEventListener('drop', (event) => {
    if (!event.dataTransfer.types.includes('Files')) return
    event.preventDefault()
    const file = event.dataTransfer.files[0]
    if (file && canOpen()) onFile(file)
  })
}
