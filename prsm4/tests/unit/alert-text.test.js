import { test } from 'node:test'
import assert from 'node:assert/strict'
import cytoscape from 'cytoscape'
import { alertHtmlMsg, alertMsg, bindAlertDismissal, statusMsg } from '../../src/shared/utils.js'
import { DrawingMode } from '../../src/app/drawing-mode.js'
import { Analysis } from '../../src/app/analysis.js'
import { Collaboration } from '../../src/app/collab.js'
import { NetworkSettings } from '../../src/app/netsettings.js'
import { MapStore } from '../../src/graph/store.js'

/**
 * Install minimal DOM globals for status and alert helpers.
 * @param {object} t node:test context for cleanup
 * @returns {{errMsg: object, statusBar: object, layoutSelect: object}} Elements under test.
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
  const layoutSelect = { value: 'fan', tagName: 'SELECT' }
  const listeners = new Map()
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      body: {},
      getElementById: (id) => ({ errMsg, statusBar, layoutSelect })[id],
      addEventListener: (name, callback) => {
        listeners.set(name, callback)
      },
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
  return {
    errMsg,
    statusBar,
    layoutSelect,
    pointerdown: () => listeners.get('pointerdown')?.(),
    click: (detail = 0, target) => listeners.get('click')?.({ detail, target }),
  }
}

test('Fan layout reports an error without a selected visible factor', async (t) => {
  const { errMsg, statusBar, layoutSelect, pointerdown, click } = installDom(t)
  bindAlertDismissal()
  const cy = cytoscape({ headless: true, elements: [{ data: { id: 'a' } }] })
  let moved = false
  const settings = { cy, store: { moveNodes: () => (moved = true) } }
  pointerdown()
  await NetworkSettings.prototype.runLayout.call(settings, 'fan')
  click(1)
  click(0, layoutSelect)
  assert.equal(errMsg.textContent, 'A factor must be selected before applying the Fan layout')
  assert.equal(statusBar.textContent, '')
  assert.equal(layoutSelect.value, 'off')
  assert.equal(moved, false)
  pointerdown()
  assert.equal(errMsg.textContent, '')
  cy.destroy()
})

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

test('clicking dismisses an existing warning or error but not informational alerts', (t) => {
  const { errMsg, click, pointerdown } = installDom(t)
  bindAlertDismissal()
  alertMsg('A warning', 'warn')
  pointerdown()
  assert.equal(errMsg.textContent, '')
  assert.equal(errMsg.style.opacity, 0)
  alertMsg('An error', 'error')
  click()
  assert.equal(errMsg.textContent, '')
  alertMsg('Information', 'info')
  pointerdown()
  assert.equal(errMsg.textContent, 'Information')
})

test('unfollowing clears the follow alert without clearing a newer alert', (t) => {
  const { errMsg } = installDom(t)
  const collab = { followed: null, showAvatars() {}, follow() {} }
  const user = { id: 1, name: 'Another user' }
  Collaboration.prototype.toggleFollow.call(collab, user)
  assert.equal(errMsg.textContent, 'Following Another user')
  Collaboration.prototype.toggleFollow.call(collab, { id: 2, name: 'Third user' })
  assert.equal(errMsg.textContent, 'Following Third user')
  Collaboration.prototype.toggleFollow.call(collab, { id: 2 })
  assert.equal(errMsg.textContent, '')
  Collaboration.prototype.toggleFollow.call(collab, user)
  Collaboration.prototype.toggleFollow.call(collab, user)
  assert.equal(errMsg.textContent, '')
  assert.equal(errMsg.style.opacity, 0)
  Collaboration.prototype.toggleFollow.call(collab, user)
  alertMsg('A different message', 'info')
  Collaboration.prototype.toggleFollow.call(collab, user)
  assert.equal(errMsg.textContent, 'A different message')
})

test('overlapping Collections report every factor in an error alert', (t) => {
  const { errMsg, statusBar } = installDom(t)
  const store = new MapStore()
  const cy = cytoscape({ headless: true, styleEnabled: true })
  t.after(() => {
    cy.destroy()
    store.doc.destroy()
  })
  const a = store.addNode({ label: '<First>', x: 20, y: 20 })
  const b = store.addNode({ label: 'Second', x: 60, y: 20 })
  cy.add([
    { data: { id: a }, position: { x: 20, y: 20 } },
    { data: { id: b }, position: { x: 60, y: 20 } },
  ])
  store.addRegion({ kind: 'collection', x: 40, y: 20, memberIds: [a, b] })
  const drawing = Object.assign(Object.create(DrawingMode.prototype), {
    cy,
    store,
    active: true,
    start: { x: 0, y: 0 },
    tool: 'collection',
    options: { fill: '#b8d8ef', stroke: '#000000', strokeWidth: 2 },
    previousPanning: true,
    readOnly: () => false,
  })
  drawing.finishGesture({ position: { x: 100, y: 50 } })
  assert.equal(errMsg.textContent, 'The factors <First>, Second are already in a Collection')
  assert.equal(errMsg.style.backgroundColor, '#c00')
  assert.equal(statusBar.textContent, '')
  assert.equal(store.regions.size, 1)
})

test('Collection and clustering restrictions report error alerts', (t) => {
  const { errMsg, statusBar } = installDom(t)
  const store = new MapStore()
  t.after(() => store.doc.destroy())
  const id = store.addNode({ label: 'Factor' })
  store.addRegion({ kind: 'collection', x: 0, y: 0, memberIds: [id] })
  let reset = false
  Analysis.prototype.cluster.call({ store, showSettings: () => (reset = true) }, 'style')
  assert.equal(errMsg.textContent, 'Delete Collections before clustering factors')
  assert.equal(errMsg.style.backgroundColor, '#c00')
  assert.equal(reset, true)
  store.meta.set('settings', { cluster: 'style' })
  DrawingMode.prototype.setTool.call({ store }, 'collection')
  assert.equal(errMsg.textContent, 'Remove clustering before creating a Collection')
  assert.equal(errMsg.style.backgroundColor, '#c00')
  assert.equal(statusBar.textContent, '')
})
