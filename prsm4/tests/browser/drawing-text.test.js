// Run in the browser test bed with ?drawing-text-tests.
import { bindRegions } from '../../src/graph/regions-binding.js'
import { DrawingMode } from '../../src/app/drawing-mode.js'
import { DrawingResize } from '../../src/app/drawing-resize.js'
import { fitText } from '../../src/app/drawing-text.js'

/**
 * Check wrapped text creation, resizing and collaboration with real font measurements.
 * @param {object} view Local test view.
 * @param {object} peer Other user's test view.
 * @returns {Promise<void>}
 */
export async function runDrawingTextTests(view, peer) {
  const assert = (condition, message) => {
    if (!condition) throw new Error(message)
  }
  await document.fonts.load('24px Oxygen')
  const { cy, store } = view
  const binding = bindRegions(cy, store, (message) => {
    throw new Error(message)
  })
  binding.setDrawingMode(true)
  try {
    const draft = {
      kind: 'text',
      x: 200,
      y: 200,
      width: 160,
      height: 80,
      text: 'Some long text wraps across several lines and includes Supercalifragilisticexpialidocious',
      fontSize: 24,
      fontFamily: 'Oxygen',
    }
    const id = store.addRegion({ ...draft, ...fitText(cy, draft) })
    const original = store.regions.get(id)
    const top = original.y - original.height / 2
    const node = cy.getElementById(id)
    node.select()
    const resize = Object.assign(Object.create(DrawingResize.prototype), {
      cy,
      store,
      drawing: { active: true, tool: '', readOnly: () => false, binding },
      schedule: () => {},
    })
    resize.start('e')
    resize.preview(-80, 0)
    resize.commit()
    const narrow = store.regions.get(id)
    assert(narrow.width === 80 && narrow.height > original.height, 'Narrow text did not wrap')
    assert(narrow.y - narrow.height / 2 === top, 'Resizing moved the top edge')
    assert(narrow.fontSize === 24, 'Resizing changed the font size')
    assert(peer.store.regions.get(id).height === narrow.height, 'Text resize did not synchronize')
    const context = document.createElement('canvas').getContext('2d')
    context.font = 'normal normal 24px Oxygen'
    const lines = node._private.rscratch.labelWrapCachedLines
    assert(
      lines.every((line) => context.measureText(line.replace(/[\s\u200b]+$/gu, '')).width <= 80),
      'A long word overflowed the text box'
    )
    assert(node.style('label').startsWith('Some long text'), 'Words were broken unnecessarily')
    store.undo()
    assert(store.regions.get(id).width === 160, 'Undo did not restore the text width')
    store.redo()
    resize.start('e')
    resize.preview(160, 0)
    resize.commit()
    const wide = store.regions.get(id)
    assert(wide.width === 240 && wide.height < narrow.height, 'Widening did not reduce height')
    assert(wide.y - wide.height / 2 === top, 'Widening moved the top edge')
    const drawing = Object.assign(Object.create(DrawingMode.prototype), {
      cy,
      store,
      active: true,
      tool: '',
      options: {},
      selectedIds: () => [id],
      readOnly: () => false,
    })
    drawing.setOption('fontSize', 32)
    const larger = store.regions.get(id)
    assert(larger.width === wide.width && larger.fontSize === 32, 'Font option changed width')
    assert(larger.y - larger.height / 2 === top, 'Changing font size moved the top edge')
    drawing.editText(id)
    const input = document.querySelector('.drawing-text-editor textarea')
    input.value = 'Short'
    input.dispatchEvent(new Event('blur'))
    const short = store.regions.get(id)
    assert(short.width === wide.width && short.height < larger.height, 'Short text did not fit')
    assert(short.y - short.height / 2 === top, 'Editing moved the top edge')
    document.getElementById('info').textContent = 'Drawing text tests passed'
  } finally {
    binding.destroy()
  }
}
