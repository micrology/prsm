import { test } from 'node:test'
import assert from 'node:assert/strict'
import { alertHtmlMsg, alertMsg, statusMsg } from '../../src/shared/utils.js'

/**
 * Install minimal DOM globals for status and alert helpers.
 * @param {object} t node:test context for cleanup
 * @returns {{errMsg: object, statusBar: object}} Elements under test.
 */
function installDom(t) {
  const originals = new Map(
    ['document', 'window'].map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)])
  )
  t.after(() => {
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor)
      else delete globalThis[name]
    }
  })
  const errMsg = {
    style: {},
    classList: { add() {}, remove() {} },
    addEventListener() {},
    textContent: '',
    innerHTML: '',
  }
  const statusBar = { textContent: '' }
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      body: {},
      getElementById: (id) => ({ errMsg, statusBar }[id]),
    },
  })
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      getComputedStyle: () => ({
        getPropertyValue: (name) =>
          ({
            '--primary-color': '#06c',
            '--warning-color': '#fc0',
            '--alert-color': '#c00',
          })[name] ?? '',
      }),
    },
  })
  return { errMsg, statusBar }
}

test('alertMsg and statusMsg render collaborator text without HTML injection', (t) => {
  const { errMsg, statusBar } = installDom(t)
  const payload = `<img src=x onerror=alert(1)>Nice & "quoted"`
  alertMsg(`Following ${payload}`, 'info')
  assert.equal(errMsg.textContent, `Following ${payload}`)
  assert.equal(errMsg.innerHTML, '')
  statusMsg(payload)
  assert.equal(statusBar.textContent, payload)
})

test('alertHtmlMsg strips markup instead of injecting HTML', (t) => {
  const { errMsg } = installDom(t)
  alertHtmlMsg('<strong>Saved</strong>', 'info')
  assert.equal(errMsg.textContent, 'Saved')
  assert.equal(errMsg.innerHTML, '')
})
