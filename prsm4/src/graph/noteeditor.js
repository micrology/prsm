/*********************************************************************************************

PRSM Participatory System Mapper

Copyright (c) [2022] Nigel Gilbert email: prsm@prsm.uk
This software is licenced under the PolyForm Noncommercial License 1.0.0
<https://polyformproject.org/licenses/noncommercial/1.0.0>
See the file LICENSE.md for details.

Provides rich-text editing for map notes.
********************************************************************************************/

/* ****************************************************************************************
noteeditor.js: a dialog with a Quill editor for the (whole) note of a factor or link.
**************************************************************************************** */
import Quill from 'quill'
import 'quill/dist/quill.snow.css'
import { secureQuill, sanitizeNoteContents } from '../shared/quill-safe.js'

secureQuill(Quill)

const TOOLBAR = [
  'bold',
  'italic',
  'underline',
  'link',
  { list: 'ordered' },
  { list: 'bullet' },
  { indent: '-1' },
  { indent: '+1' },
]

/**
 * Open a rich-text note editor and return the saved or cancelled result.
 * @param {object|string|undefined} note existing note, a Quill delta or plain text
 * @param {string} label Label of the factor or link.
 * @returns {Promise<object|null|undefined>} the new note as a delta, null if the user emptied it,
 *   undefined if the user cancelled
 */
export function editNote(note, label = '') {
  return new Promise((resolve) => {
    const dialog = document.createElement('dialog')
    dialog.className = 'note-dialog'
    dialog.setAttribute('aria-labelledby', 'table-note-title')
    const header = document.createElement('header')
    header.className = 'note-dialog-header'
    const title = document.createElement('h1')
    title.id = 'table-note-title'
    title.textContent = label || 'Notes'
    const close = document.createElement('form')
    close.method = 'dialog'
    close.innerHTML =
      '<button class="note-dialog-close" value="cancel" aria-label="Close without saving">×</button>'
    header.append(title, close)
    const holder = document.createElement('div')
    const buttons = document.createElement('form')
    buttons.method = 'dialog'
    buttons.className = 'note-dialog-actions'
    buttons.innerHTML = '<button class="note-dialog-save" value="ok">Save</button>'
    dialog.append(header, holder, buttons)
    document.body.append(dialog)
    const editor = new Quill(holder, {
      modules: { toolbar: TOOLBAR },
      placeholder: 'Notes',
      theme: 'snow',
    })
    if (note instanceof Object) editor.setContents(sanitizeNoteContents(note))
    else editor.setText(note ?? '')
    dialog.addEventListener('close', () => {
      const empty = editor.getText().trim() === '' && editor.getLength() <= 1
      const result =
        dialog.returnValue === 'ok'
          ? empty
            ? null
            : sanitizeNoteContents({ ops: editor.getContents().ops })
          : undefined
      dialog.remove()
      resolve(result)
    })
    dialog.showModal()
    editor.focus()
  })
}
