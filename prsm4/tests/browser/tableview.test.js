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
    assert(buttons.length === 7, 'Expected seven toolbar buttons')
    for (const button of buttons) {
      const tip = document.getElementById(button.getAttribute('aria-describedby'))
      assert(tip?.textContent && tip.getAttribute('role') === 'tooltip', 'Button has no tooltip')
    }
    const copy = buttons.find((button) => button.textContent === 'Copy')
    copy.click()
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
    await new Promise((resolve) => setTimeout(resolve, 2100))
    assert(table.copyFeedback.textContent === '', 'Copy feedback did not clear')
    document.getElementById('info').textContent = 'Table tests passed'
  } finally {
    table.onError = originalError
    if (originalClipboard) Object.defineProperty(navigator, 'clipboard', originalClipboard)
    else delete navigator.clipboard
  }
}
