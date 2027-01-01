import test from 'node:test'
import assert from 'node:assert/strict'
import { bindFileDrop, refuseStrayFiles } from '../../src/app/file-drop.js'

/** Dispatch a drag event carrying the given data and return it. */
function drag(target, type, types, files = []) {
  const event = new Event(type, { cancelable: true })
  event.dataTransfer = { types, files, dropEffect: 'move' }
  target.dispatchEvent(event)
  return event
}

/** Bind a drop target that records the files it is asked to open. */
function setup(canOpen = true) {
  const target = new EventTarget()
  const opened = []
  bindFileDrop(target, { canOpen: () => canOpen, onFile: (file) => opened.push(file) })
  return { target, opened }
}

test('a dropped file is opened instead of being loaded by the browser', () => {
  const { target, opened } = setup()
  const over = drag(target, 'dragover', ['Files'])
  assert.equal(over.defaultPrevented, true)
  assert.equal(over.dataTransfer.dropEffect, 'copy')
  const drop = drag(target, 'drop', ['Files'], ['first.prsm', 'second.prsm'])
  assert.equal(drop.defaultPrevented, true)
  assert.deepEqual(opened, ['first.prsm'])
})

test('files are refused when the map cannot be replaced', () => {
  const { target, opened } = setup(false)
  const over = drag(target, 'dragover', ['Files'])
  assert.equal(over.defaultPrevented, true)
  assert.equal(over.dataTransfer.dropEffect, 'none')
  assert.equal(drag(target, 'drop', ['Files'], ['map.prsm']).defaultPrevented, true)
  assert.deepEqual(opened, [])
})

test('files dragged elsewhere on the page are refused, except over a notes editor', () => {
  for (const [editor, refused] of [
    [null, true],
    [{}, false],
  ]) {
    const page = new EventTarget()
    page.closest = () => editor
    refuseStrayFiles(page)
    for (const type of ['dragover', 'drop']) {
      const event = drag(page, type, ['Files'], ['map.prsm'])
      assert.equal(event.defaultPrevented, refused)
      assert.equal(event.dataTransfer.dropEffect, refused ? 'none' : 'move')
    }
  }
})

test('the page guard leaves a drop target’s own choice alone', () => {
  const { target } = setup()
  refuseStrayFiles(target)
  assert.equal(drag(target, 'dragover', ['Files']).dataTransfer.dropEffect, 'copy')
})

test('dragged text is left to the browser', () => {
  const { target, opened } = setup()
  assert.equal(drag(target, 'dragover', ['text/plain']).defaultPrevented, false)
  assert.equal(drag(target, 'drop', ['text/plain']).defaultPrevented, false)
  assert.deepEqual(opened, [])
})
