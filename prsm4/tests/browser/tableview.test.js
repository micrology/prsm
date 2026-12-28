// Run in the browser test bed with ?table-tests.

/**
 * Check clipboard feedback and toolbar tooltips.
 * @param {import('../../src/graph/tableview.js').TableView} table Table under test.
 * @returns {Promise<void>}
 */
export async function runTableTests(table) {
  const assert = (condition, message) => {
    if (!condition) throw new Error(message)
  }
  const originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
  const originalError = table.onError
  const originalOpen = window.open
  let resolveCopy
  let copied
  let error
  try {
    document.getElementById('table').hidden = false
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: (text) => {
          copied = text
          return new Promise((resolve) => (resolveCopy = resolve))
        },
      },
    })
    table.onError = (reason) => (error = reason)
    const buttons = [...table.container.querySelectorAll('.table-bar button')]
    assert(buttons.length === 8, 'Expected eight toolbar buttons')
    for (const button of buttons) {
      const tip = document.getElementById(button.getAttribute('aria-describedby'))
      assert(tip?.textContent && tip.getAttribute('role') === 'tooltip', 'Button has no tooltip')
    }
    const copy = buttons.find((button) => button.textContent === 'Copy')
    copy.click()
    assert(copy.parentElement.classList.contains('tip-dismissed'), 'Click did not dismiss tooltip')
    copy.parentElement.dispatchEvent(new Event('pointerenter'))
    assert(!copy.parentElement.classList.contains('tip-dismissed'), 'Tooltip did not reset')
    assert(
      table.copyFeedback.textContent === '',
      'Copy feedback appeared before the write finished'
    )
    assert(copied.includes('Label'), 'Clipboard did not receive table headings')
    resolveCopy()
    await new Promise((resolve) => setTimeout(resolve, 0))
    assert(table.copyFeedback.textContent === 'Copied.', 'Successful copy was not confirmed')
    navigator.clipboard.writeText = () => Promise.reject(new Error('Denied'))
    copy.click()
    await new Promise((resolve) => setTimeout(resolve, 0))
    assert(table.copyFeedback.textContent === 'Copy failed.', 'Failed copy was not reported')
    assert(error?.message === 'Denied', 'Clipboard error was not forwarded')

    let helpUrl
    const help = buttons.find((button) => button.textContent === 'Help')
    let helpDismissedAtOpen = false
    window.open = (url) => {
      helpDismissedAtOpen = help.parentElement.classList.contains('tip-dismissed')
      helpUrl = url
    }
    help.click()
    assert(helpUrl.endsWith('/doc/help4/doc_build/manual/Introduction.html'), 'Wrong help URL')
    assert(helpDismissedAtOpen, 'Help tooltip remained visible while opening the manual')

    const first = table.store.addNode({ label: 'Visible', style: 'group0' })
    const second = table.store.addNode({ label: 'Filtered out', style: 'group0', locked: true })
    table.selected = new Set([second])
    table.filterOpen = true
    table.filter = { field: 'label', op: '=', value: 'Visible' }
    table.render()
    const selectAll = table.container.querySelector('.titles input[type="checkbox"]')
    selectAll.click()
    assert(
      table.selected.has(first) && !table.selected.has(second),
      'Selection included hidden row'
    )
    const size = table.columns().find((col) => col.id === 'value')
    const input = table.textInput(size, { id: first, rec: table.store.nodes.get(first) })
    assert(input.min === '1' && input.max === '10' && input.step === '1', 'Wrong size limits')
    for (const invalid of ['0', '11', '2.5', '']) {
      input.value = invalid
      assert(!input.validity.valid, `Invalid size ${invalid} was accepted`)
    }
    input.value = '10'
    input.dispatchEvent(new Event('blur'))
    assert(table.store.nodes.get(first).value === 100, 'Size 10 did not reach slider maximum')

    const note = table.container.querySelector('.cell-note')
    note.click()
    const dialog = document.querySelector('.note-dialog')
    assert(
      dialog?.open && dialog.querySelector('h1').textContent === 'Visible',
      'Wrong note heading'
    )
    assert(!dialog.querySelector('.note-dialog-actions button[value="cancel"]'), 'Cancel remains')
    assert(dialog.querySelector('.note-dialog-header .note-dialog-close'), 'Missing close button')
    dialog.querySelector('.ql-editor').textContent = 'Unsaved change'
    dialog.querySelector('.note-dialog-close').click()
    await new Promise((resolve) => setTimeout(resolve, 0))
    assert(!document.querySelector('.note-dialog'), 'Note dialog did not close')
    assert(!table.store.nodes.get(first).note, 'Closing saved an unsaved note')

    table.filter = { field: 'locked', op: 'checked', value: '' }
    table.render()
    assert(table.scroller.querySelectorAll('tbody tr').length === 1, 'Tick filter did not apply')
    assert(table.scroller.querySelector('tbody').textContent.includes('Filtered out'), 'Wrong row')
    assert(table.filterBar.querySelector('input').disabled, 'Tick filter should not require text')

    buttons.find((button) => button.textContent === 'Add column').click()
    const field = Object.keys(table.store.attributeTitles()).at(-1)
    table.store.setAttributeTitle(field, 'Priority')
    table.render()
    const heading = [...table.scroller.querySelectorAll('th')].find((th) =>
      th.textContent.includes('Priority')
    )
    heading.querySelector('.delete-column').click()
    table.store.undo()
    assert(table.store.attributeTitles()[field] === 'Priority', 'Undo did not restore column')
    table.store.redo()
    assert(table.store.attributeTitles()[field] === '*deleted*', 'Redo did not delete column')

    table.store.addEdge({ source: first, target: second, style: 'edge0', label: 'Link note' })
    buttons.find((button) => button.textContent === 'Links').click()
    table.scroller.querySelector('.cell-note').click()
    const linkDialog = document.querySelector('.note-dialog')
    assert(linkDialog?.querySelector('h1').textContent === 'Link note', 'Wrong link note heading')
    linkDialog.querySelector('.note-dialog-close').click()
    await new Promise((resolve) => setTimeout(resolve, 0))
    await new Promise((resolve) => setTimeout(resolve, 2100))
    assert(table.copyFeedback.textContent === '', 'Copy feedback did not clear')
    document.getElementById('info').textContent = 'Table tests passed'
  } finally {
    table.onError = originalError
    window.open = originalOpen
    if (originalClipboard) Object.defineProperty(navigator, 'clipboard', originalClipboard)
    else delete navigator.clipboard
  }
}
