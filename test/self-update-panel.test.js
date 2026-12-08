import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { runInNewContext } from 'node:vm'
import React from 'react'
import { act, create } from 'react-test-renderer'

const client = await readFile(new URL('../client.js', import.meta.url), 'utf8')
const commit = '1234567890abcdef1234567890abcdef12345678'

// Exercise the real panel slot, with a fake Host HTTP API and page clock.
async function renderPanel(t, { autoCheckMinutes = 0, repos = [], locale = 'en', settings = {} } = {}) {
  const requests = []
  let pageSettings = { autoCheckMinutes, ...settings }
  let installer = { version: '1.2.3', status: 'unchecked' }
  let render
  let now = 100_000
  let tick
  const ctx = {
    effect: (run, label) => { if (label.endsWith('main panel')) run() },
    slots: { inject: (_, run) => run(), register: (_, panel) => { render = panel } },
    locale: { register() {}, bind: () => (key) => locale === 'zh' ? zh[key] : undefined },
  }
  const zh = JSON.parse(await readFile(new URL('../locale/zh.json', import.meta.url), 'utf8'))
  const fetch = async (url, options) => {
    const route = url.split('/').pop()
    if (route === 'list') return Response.json({ ok: true, installer, repos, settings: pageSettings })
    const { promise, resolve } = Promise.withResolvers()
    const requestBody = JSON.parse(options.body)
    requests.push({ route, body: requestBody, respond(body, status = 200) {
      installer = body.installer ?? installer
      if (route === 'settings' && requestBody.settings !== undefined) pageSettings = requestBody.settings
      resolve(Response.json(body, { status }))
    } })
    return promise
  }
  runInNewContext(client, {
    window: { __ModuleLoader__: { load: ({ factory }) => factory(() => React).apply(ctx) } },
    document: { visibilityState: 'visible', addEventListener() {}, removeEventListener() {} },
    Date: { now: () => now },
    fetch, setTimeout, clearTimeout, setInterval: (cb) => { tick = cb }, clearInterval() {},
  })
  let view
  await act(async () => { view = create(render()) })
  t.after(() => act(() => view.unmount()))
  const button = (label) => view.root.findAllByType('button').find((node) => text(node) === label)
  const headerText = () => text(view.root.findByType('header'))
  return { view, button, headerText, requests, elapse: (ms) => { now += ms; tick() } }
}

function text(node) {
  if (typeof node === 'string') return node
  if (node.props?.['aria-hidden'] === 'true') return ''
  return node.children.map(text).filter(Boolean).join(' ')
}

// Small spec: the header offers only a checked newer version and triggers a separate explicit update.
test('the empty Dev plugins page can check and explicitly update the Installer', async (t) => {
  const { button, headerText, requests } = await renderPanel(t)
  assert.match(headerText(), /Installer v1\.2\.3/)
  assert.equal(button('Update Installer'), undefined)
  assert.equal(button('Check for updates').props.disabled, true)
  assert.equal(button('Check for Installer updates').props.disabled, false)
  await act(async () => button('Check for Installer updates').props.onClick())
  assert.deepEqual(requests.map(({ route }) => route), ['check-installer'])
  await act(async () => requests[0].respond({ ok: true, installer: {
    version: '1.2.3', status: 'update-available', candidate: { commit, version: '1.2.4' },
  } }))
  assert.match(headerText(), /1\.2\.4/)
  assert.deepEqual(requests.map(({ route }) => route), ['check-installer'])
  await act(async () => button('Update Installer').props.onClick())
  assert.equal(requests[1].route, 'update-installer')
  assert.deepEqual(requests[1].body, { commit })
  assert.equal(button('Check for updates').props.disabled, true)
  await act(async () => requests[1].respond({ ok: true, installer: {
    version: '1.2.3', status: 'current', lastUpdate: { status: 'restart-required', targetVersion: '1.2.4' },
  } }))
  assert.match(headerText(), /Installer v1\.2\.3/)
  assert.match(headerText(), /Restart DeepSeek Harness.*1\.2\.4/)
  assert.equal(button('Update Installer'), undefined)
})

// Small spec: the ordinary manual check only refreshes registered repositories.
test('the registered plugin check does not check the Installer', async (t) => {
  const { button, headerText, requests } = await renderPanel(t, {
    repos: [{ id: 'demo', packageName: 'demo-plugin' }],
  })
  await act(async () => button('Check for updates').props.onClick())
  await act(async () => requests[0].respond({ ok: true, repos: [{ id: 'demo', packageName: 'demo-plugin' }] }))
  assert.deepEqual(requests.map(({ route }) => route), ['check'])
  assert.doesNotMatch(headerText(), /No newer Installer version/)
})

// Small spec: a repo batch neither uses the self-update route nor delays automatic checks.
test('Update all does not reset the Installer automatic check clock', async (t) => {
  const { button, requests, elapse } = await renderPanel(t, {
    autoCheckMinutes: 1,
    repos: [{ id: 'demo', packageName: 'demo-plugin', installed: true, batchEligible: true }],
  })
  const repoResults = [{ id: 'demo', packageName: 'demo-plugin', installed: true, batchEligible: true }]
  assert.deepEqual(requests.map(({ route }) => route), ['check', 'check-installer'])
  await act(async () => requests[0].respond({ ok: true, repos: repoResults }))
  await act(async () => requests[1].respond({ ok: true, installer: { version: '1.2.3', status: 'current' } }))
  await act(async () => elapse(59_000))
  await act(async () => button('Update all').props.onClick())
  assert.equal(requests[2].route, 'update-all')
  await act(async () => requests[2].respond({ ok: true, updated: [], current: 1, skipped: [], failed: [] }))
  await act(async () => elapse(1_000))
  assert.deepEqual(requests.map(({ route }) => route), ['check', 'check-installer', 'update-all', 'check', 'check-installer'])
  await act(async () => {
    requests[3].respond({ ok: true, repos: repoResults })
    requests[4].respond({ ok: true, installer: { version: '1.2.3', status: 'current' } })
  })
})

// Small spec: empty-registry auto checks work, and self-check failures stay visible in Chinese.
test('a Chinese Dev plugins panel checks Installer automatically with zero repositories', async (t) => {
  const { button, headerText, requests } = await renderPanel(t, { locale: 'zh', autoCheckMinutes: 1 })
  assert.deepEqual(requests.map(({ route }) => route), ['check-installer'])
  assert.ok(button('正在检查安装器…'))
  await act(async () => requests[0].respond({ ok: true, installer: {
    version: '1.2.3', status: 'check-error', detail: 'GitHub returned HTTP 503',
  } }))
  assert.match(headerText(), /安装器 v1\.2\.3/)
  assert.match(headerText(), /无法检查安装器更新.*GitHub returned HTTP 503/)
  assert.equal(button('更新安装器'), undefined)
})

// Small spec: a check must not reflow the page. The status row is always mounted, and the
// update buttons reserve the wider label, so the header keeps one height and one row.
test('the Dev plugins header keeps its status line and button widths across a check', async (t) => {
  const { view, button, requests } = await renderPanel(t)
  const header = () => view.root.findByType('header')
  const meta = () => header().findByProps({ className: 'dki-header-meta' })
  const statusLine = () => header().findByProps({ className: 'dki-muted dki-update-hint dki-installer-status' })
  const labels = (node) => node
    .findAll((child) => typeof child.type === 'string' && child.props.className?.startsWith('dki-label-stack-line'))
    .map((child) => child.children.join(''))

  // The status row exists before the first check, so the header cannot gain a line later.
  assert.deepEqual(meta().children.map((child) => child.props.className), [
    'dki-muted dki-update-hint',
    'dki-update-actions',
    'dki-muted dki-update-hint dki-installer-status',
  ])
  assert.equal(statusLine().props.role, undefined)
  assert.equal(text(statusLine()), '')
  // Both labels live in the button, so its width is the wider label in every state.
  assert.deepEqual(labels(button('Check for Installer updates')), ['Check for Installer updates', 'Checking Installer…'])

  await act(async () => button('Check for Installer updates').props.onClick())
  assert.deepEqual(labels(button('Checking Installer…')), ['Checking Installer…', 'Check for Installer updates'])

  await act(async () => requests[0].respond({ ok: true, installer: { version: '1.2.3', status: 'current' } }))
  assert.deepEqual(labels(button('Check for Installer updates')), ['Check for Installer updates', 'Checking Installer…'])
  assert.match(text(statusLine()), /No newer Installer version/)
  assert.equal(statusLine().props.role, 'status')
})

// Small spec: a certificate-chain failure is named on the page and leads to the transport settings.
test('a certificate-chain failure is explained and links to settings', async (t) => {
  const { view, button, headerText, requests } = await renderPanel(t)
  await act(async () => button('Check for Installer updates').props.onClick())
  await act(async () => requests[0].respond({ ok: true, installer: {
    version: '1.2.3', status: 'check-error', reason: 'tls-certificate', detail: 'unable to get local issuer certificate',
  } }))
  assert.match(headerText(), /TLS certificate chain verification failed/)
  assert.match(headerText(), /intermediary device rewriting TLS/)
  const openSettings = button('Open settings')
  assert.ok(openSettings)
  await act(async () => openSettings.props.onClick())
  assert.match(text(view.root), /Git CA file \(optional\)/)
  assert.match(text(view.root), /HTTPS proxy \(optional\)/)
})

// Small spec: a repository check error caused by TLS keeps the restart history but names the certificate cause.
test('a repository certificate failure keeps its details and offers the settings link', async (t) => {
  const { view, button } = await renderPanel(t, {
    repos: [{
      id: 'demo', packageName: 'demo-plugin', installed: true, dir: '/cache/demo', status: 'error',
      error: 'tls-certificate', errorDetail: 'self-signed certificate in certificate chain',
      flags: { canInstall: true },
    }],
  })
  assert.match(text(view.root), /TLS certificate chain verification failed/)
  assert.match(text(view.root), /self-signed certificate in certificate chain/)
  const openSettings = button('Open settings')
  assert.ok(openSettings)
  await act(async () => openSettings.props.onClick())
  assert.match(text(view.root), /Git CA file \(optional\)/)
})

// Small spec: turning off verification is explicit, saved, and keeps warning after the page reloads.
test('the skip-verification warning persists across a settings reload', async (t) => {
  const { view, button, headerText, requests } = await renderPanel(t)
  assert.doesNotMatch(headerText(), /TLS verification is off/)
  await act(async () => button('Settings').props.onClick())
  const checkbox = view.root.findAllByType('input').find((node) => node.props.type === 'checkbox')
  assert.equal(checkbox.props.checked, false)
  await act(async () => checkbox.props.onChange({ target: { checked: true } }))
  assert.match(text(view.root), /TLS verification is off/)
  await act(async () => button('Save').props.onClick())
  assert.equal(requests[0].route, 'settings')
  assert.equal(requests[0].body.settings.skipTlsVerify, true)
  await act(async () => requests[0].respond({ ok: true }))
  assert.match(headerText(), /TLS verification is off/)
  assert.match(text(view.root), /TLS verification is off/)
})
