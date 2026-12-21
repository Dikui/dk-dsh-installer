import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { runInNewContext } from 'node:vm'
import React from 'react'
import { act, create } from 'react-test-renderer'

const client = await readFile(new URL('../client.js', import.meta.url), 'utf8')
const commit = '1234567890abcdef1234567890abcdef12345678'

// Exercise the real panel slot, with a fake Host HTTP API and page clock.
async function renderPanel(t, { autoCheckMinutes = 0, repos = [], locale = 'en', settings = {}, githubAuth } = {}) {
  const requests = []
  const routes = []
  let pageSettings = { autoCheckMinutes, ...settings }
  let installer = { version: '1.2.3', status: 'unchecked' }
  let listFailure
  let listGate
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
    routes.push(url)
    const route = url.split('/').pop()
    if (route === 'list') {
      if (listGate) await listGate.promise
      if (listFailure) return Response.json({ ok: false, detail: listFailure }, { status: 500 })
      return Response.json({ ok: true, installer, repos, githubAuth, settings: pageSettings })
    }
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
  return {
    get view() { return view }, button, headerText, requests, routes,
    async reopenPending() {
      await act(async () => view.unmount())
      listGate = Promise.withResolvers()
      await act(async () => { view = create(render()) })
      return () => act(async () => { listGate.resolve() })
    },
    setRepos: (next) => { repos = next },
    failList: (detail) => { listFailure = detail },
    elapse: (ms) => { now += ms; tick() },
  }
}

function text(node) {
  if (typeof node === 'string') return node
  if (node.props?.['aria-hidden'] === 'true') return ''
  return node.children.map(text).filter(Boolean).join(' ')
}

test('connection test uses unsaved network fields without changing saved settings', async (t) => {
  const { view, button, requests } = await renderPanel(t, { settings: { skipTlsVerify: true } })
  await act(async () => button('Settings').props.onClick())
  const input = view.root.findByProps({ placeholder: '140.82.112.4' })
  await act(async () => input.props.onChange({ target: { value: '192.0.2.5' } }))
  await act(async () => button('Test connection').props.onClick())
  assert.equal(requests[0].route, 'test-connection')
  assert.deepEqual(requests[0].body, { githubIp: '192.0.2.5' })
  assert.equal(button('Save').props.disabled, true)
  await act(async () => requests[0].respond({ ok: true, head: commit }))
  assert.match(text(view.root), /shallow clone and fetch passed/)
  await act(async () => button('Save').props.onClick())
  assert.equal(requests[1].body.settings.githubIp, '192.0.2.5')
  await act(async () => requests[1].respond({ ok: true }))
})

test('Save finishes before a slow branch retry and preserves unrelated rows', async t => {
  const repos = [{ id: 'remote', packageName: 'remote-demo', source: 'git', lastCheck: { error: 'Git timed out' } },
    { id: 'local', packageName: 'local-demo', source: 'tgz' }]
  const { button, requests, routes, view } = await renderPanel(t, { repos })
  await act(async () => button('Settings').props.onClick())
  await act(async () => button('Save').props.onClick())
  assert.ok(button('Saving…'))
  await act(async () => requests[0].respond({ ok: true, settings: { githubMode: 'auto' }, recheckIds: ['remote'] }))
  assert.ok(button('Save'))
  assert.match(text(view.root), /Settings saved\./)
  assert.match(text(view.root), /Checking…/)
  assert.equal(requests[1].route, 'check')
  assert.deepEqual(requests[1].body, { recheckIds: ['remote'] })
  assert.equal(routes.filter(route => route.endsWith('/list')).length, 1)
  await act(async () => requests[1].respond({ ok: true, repos: [{ ...repos[0], lastCheck: {} }] }))
  assert.doesNotMatch(text(view.root), /Git timed out/)
  assert.match(text(view.root), /local-demo/)
})

test('opening and refreshing the repository list skips upstream tracking', async (t) => {
  const { view, button, routes } = await renderPanel(t, {
    repos: [{ id: 'demo', packageName: 'dk-dsh-demo', source: 'tgz', path: '/archives/demo.tgz', installed: true }],
  })
  await act(async () => button('Refresh').props.onClick())
  assert.equal(routes.filter((url) => url.endsWith('/list')).length, 2)
  assert.ok(routes.every((url) => !url.includes('/tracking/')))
  assert.doesNotMatch(text(view.root), /Track upstream|Save upstream/)
  const scroll = view.root.findByProps({ className: 'dki-scroll' })
  assert.match(text(scroll.findByType('article')), /dk-dsh-demo/)
})

test('reopening shows cached rows before the list responds, then replaces them', async (t) => {
  const panel = await renderPanel(t, { repos: [{ id: 'demo', packageName: 'old-plugin' }] })
  panel.setRepos([{ id: 'new', packageName: 'new-plugin' }])
  const finish = await panel.reopenPending()
  assert.match(text(panel.view.root), /old-plugin/)
  assert.doesNotMatch(text(panel.view.root), /Loading/)
  await finish()
  assert.match(text(panel.view.root), /new-plugin/)
  assert.doesNotMatch(text(panel.view.root), /old-plugin/)
})

test('failed background refresh keeps cached rows visible and allows retry', async (t) => {
  const panel = await renderPanel(t, { repos: [{ id: 'demo', packageName: 'cached-plugin' }] })
  panel.failList('offline')
  const finish = await panel.reopenPending()
  await finish()
  assert.match(text(panel.view.root), /cached-plugin/)
  assert.match(text(panel.view.root), /offline/)
  panel.failList(null)
  panel.setRepos([])
  await act(async () => panel.button('Refresh').props.onClick())
  assert.doesNotMatch(text(panel.view.root), /offline|cached-plugin/)
})

test('only settings shows the configured GitHub token source and quota', async (t) => {
  const reference = '/fixtures/dk-dsh-installer/github-token'
  const { view, button } = await renderPanel(t, {
    githubAuth: {
      authenticated: true, source: 'file', reference,
      anonymousLimit: 60, authenticatedLimit: 5000,
    },
  })
  assert.doesNotMatch(text(view.root), /GitHub token|5,000\/hour|github-token/)
  await act(async () => button('Settings').props.onClick())
  assert.match(text(view.root), /5,000\/hour/)
  assert.ok(text(view.root).includes(reference))
})

test('only settings shows how to raise the anonymous GitHub quota', async (t) => {
  const { view, button } = await renderPanel(t, {
    githubAuth: { authenticated: false, anonymousLimit: 60, authenticatedLimit: 5000 },
  })
  assert.doesNotMatch(text(view.root), /GitHub token|60\/hour|DSH_INSTALLER_GITHUB_TOKEN/)
  await act(async () => button('Settings').props.onClick())
  assert.match(text(view.root), /60\/hour/)
  assert.match(text(view.root), /DSH_INSTALLER_GITHUB_TOKEN/)
})

// Small regression: switching a profile development link requires consent to replace that exact link.
test('switching to a packaged install confirms the current development link before installing', async (t) => {
  const developmentLink = '/worktrees/demo plugin'
  const { view, button, requests } = await renderPanel(t, {
    repos: [{
      id: 'demo', packageName: 'demo-plugin', path: '/archives/demo.tgz', source: 'tgz',
      installed: true, batchEligible: false, developmentLink,
    }],
  })
  assert.ok(text(view.root.findByType('article')).includes(developmentLink))
  await act(async () => button('Switch to packaged install').props.onClick())
  const dialog = () => view.root.findByProps({ role: 'dialog' })
  assert.match(text(dialog()), /demo-plugin/)
  assert.ok(text(dialog()).includes(developmentLink))
  assert.match(text(dialog()), /does not delete the source directory/)
  assert.equal(dialog().type, 'dialog')
  assert.equal(dialog().props['aria-labelledby'], dialog().findByType('h2').props.id)
  assert.equal(dialog().props['aria-describedby'], dialog().findByType('p').props.id)
  assert.equal(requests.length, 0)
  await act(async () => button('Cancel').props.onClick())
  assert.equal(requests.length, 0)

  await act(async () => button('Switch to packaged install').props.onClick())
  let prevented = false
  await act(async () => dialog().props.onCancel({ preventDefault: () => { prevented = true } }))
  assert.equal(prevented, true)
  assert.equal(requests.length, 0)
  assert.equal(view.root.findAllByType('dialog').length, 0)

  await act(async () => button('Switch to packaged install').props.onClick())
  await act(async () => dialog().findAllByType('button').find((node) => text(node) === 'Switch to packaged install').props.onClick())
  assert.equal(requests[0].route, 'install')
  assert.deepEqual(requests[0].body, { id: 'demo', replaceDevelopmentLink: developmentLink })
  await act(async () => requests[0].respond({ ok: true, result: { application: 'restart-required' } }))
  assert.match(text(view.root.findByProps({ role: 'status' })), /Quit and reopen DeepSeek Harness to apply the change/)
})

test('a successful switch keeps its verified card and restart guidance if list refresh fails', async (t) => {
  const linked = { id: 'demo', packageName: 'demo-plugin', installed: true, developmentLink: '/worktrees/demo' }
  const { view, button, requests, failList } = await renderPanel(t, { repos: [linked] })
  await act(async () => button('Switch to packaged install').props.onClick())
  const dialog = view.root.findByProps({ role: 'dialog' })
  await act(async () => dialog.findAllByType('button').find((node) => text(node) === 'Switch to packaged install').props.onClick())
  failList('List API unavailable')
  await act(async () => requests[0].respond({ ok: true,
    repo: { id: 'demo', packageName: 'demo-plugin', installed: true, restartPending: true },
    result: { application: 'restart-required' },
  }))
  assert.equal(button('Switch to packaged install'), undefined)
  const notice = text(view.root.findByProps({ role: 'status' }))
  assert.match(notice, /Quit and reopen DeepSeek Harness to apply the change/)
  assert.match(notice, /Could not refresh the repository list/)
})

// Small regression: removing a link without verifying its replacement is not an installed success.
test('a partial development-link switch shows an unverified package entry and retries installation', async (t) => {
  const linked = { id: 'demo', packageName: 'demo-plugin', installed: true, developmentLink: '/worktrees/demo' }
  const panel = await renderPanel(t, { repos: [linked] })
  const { view, button, requests, setRepos } = panel
  await act(async () => button('Switch to packaged install').props.onClick())
  const dialog = view.root.findByProps({ role: 'dialog' })
  await act(async () => dialog.findAllByType('button').find((node) => text(node) === 'Switch to packaged install').props.onClick())
  setRepos([{
    id: 'demo', packageName: 'demo-plugin', installed: true, tracked: false, batchEligible: false,
    status: 'current', flags: { hasUpdate: true },
    lastInstall: { version: '0.9.0', application: 'restart-required', restartReason: 'Old restart message' },
    switchFailure: { detail: 'Plugin manager did not verify the package', restartPending: true },
  }])
  await act(async () => requests[0].respond({
    ok: false, reason: 'switch-install-failed', detail: 'Plugin manager did not verify the package',
  }, 500))
  const cardText = text(view.root.findByType('article'))
  assert.match(cardText, /development link was removed/i)
  assert.match(cardText, /package entry exists in this profile.*could not be verified/)
  assert.match(cardText, /Retry may replace the incomplete package/)
  assert.match(cardText, /If Retry fails, uninstall the incomplete package under Details and actions/)
  assert.match(cardText, /Plugin manager did not verify the package/)
  assert.match(cardText, /Quit and reopen DeepSeek Harness.*removal/)
  assert.doesNotMatch(cardText, /No update found|Remote update|No reinstall needed|Old restart message/)
  assert.doesNotMatch(text(view.root), /Package installed\./)
  assert.equal(button('Retry').props.disabled, false)
  await act(async () => button('Retry').props.onClick())
  assert.equal(view.root.findAllByProps({ role: 'dialog' }).length, 0)
  assert.equal(requests[1].route, 'install')
  assert.deepEqual(requests[1].body, { id: 'demo' })
  setRepos([{ id: 'demo', packageName: 'demo-plugin', installed: true, status: 'current' }])
  await act(async () => requests[1].respond({ ok: true, result: { application: 'applied' } }))
  assert.equal(button('Retry'), undefined)
  assert.match(text(view.root), /Package installed\./)
  const finish = await panel.reopenPending()
  assert.match(text(panel.view.root), /demo-plugin/)
  assert.doesNotMatch(text(panel.view.root), /Switch to packaged install|Retry/)
  await finish()
})

// Small regression: a failed refresh cannot mask the reason the switch was blocked.
test('profile resolution errors stay visible when reloading after a switch fails', async (t) => {
  const { view, button, requests, failList } = await renderPanel(t, { locale: 'zh', repos: [
    { id: 'demo', packageName: 'demo-plugin', installed: true, developmentLink: '/worktrees/demo' },
  ] })
  assert.match(text(view.root.findByType('article')), /当前使用开发链接:.*\/worktrees\/demo/)
  await act(async () => button('切换为打包安装').props.onClick())
  const dialog = view.root.findByProps({ role: 'dialog' })
  await act(async () => dialog.findAllByType('button').find((node) => text(node) === '切换为打包安装').props.onClick())
  failList('List API unavailable')
  await act(async () => requests[0].respond({ ok: false, reason: 'profile-resolution', detail: 'Invalid lockfile' }, 500))
  const notice = text(view.root.findByProps({ role: 'status' }))
  assert.match(notice, /无法读取当前配置的锁文件/)
  assert.match(notice, /Invalid lockfile/)
  assert.match(notice, /无法刷新仓库列表/)
  assert.doesNotMatch(notice, /List API unavailable/)
})

// Small regression: Update all explains which skipped entries are protected development links.
test('batch results separate skipped development links from other skipped repositories', async (t) => {
  const { view, button, requests } = await renderPanel(t, { repos: [
    { id: 'linked', packageName: 'linked-plugin', installed: true, batchEligible: false, developmentLink: '/worktrees/linked' },
    { id: 'tracked', packageName: 'tracked-plugin', installed: true, batchEligible: true },
    { id: 'other', packageName: 'other-plugin', installed: true, batchEligible: false },
  ] })
  await act(async () => button('Update all').props.onClick())
  await act(async () => requests[0].respond({
    ok: true, updated: [], current: 1, failed: [], skipped: ['linked-plugin', 'other-plugin'], skippedDevelopmentLinks: ['linked-plugin'],
  }))
  const result = text(view.root.findByProps({ role: 'status' }))
  assert.match(result, /Skipped \(development links\): linked-plugin/)
  assert.match(result, /Skipped: other-plugin/)
  assert.doesNotMatch(result, /linked-plugin, other-plugin/)
})

// Small regression: the protection is explained without a batch request when only links are listed.
test('a development-link card explains why it is excluded from Update all', async (t) => {
  const { view, button } = await renderPanel(t, { repos: [
    { id: 'demo', packageName: 'demo-plugin', installed: true, batchEligible: false, developmentLink: '/worktrees/demo' },
  ] })
  assert.equal(button('Update all').props.disabled, true)
  assert.match(text(view.root.findByType('article')), /Update all skips development links/)
})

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

test('the header shows both revisions and distinguishes a fast-forward from manual sync', async (t) => {
  const { button, headerText, requests, view } = await renderPanel(t)
  const candidate = { commit, version: '1.2.3' }
  for (const status of ['new-commit', 'unknown']) {
    await act(async () => button('Check for Installer updates').props.onClick())
    await act(async () => requests.at(-1).respond({ ok: true, installer: {
      version: '1.2.3', commit: status === 'unknown' ? undefined : 'b'.repeat(40), status, candidate, upstream: candidate,
    } }))
    assert.ok(headerText().includes(commit.slice(0, 7)))
    if (status === 'new-commit') assert.match(headerText(), /bbbbbbb.*New upstream commit/s)
  }
  assert.equal(button('Update Installer'), undefined)
  await act(async () => button('Sync to main').props.onClick())
  assert.equal(requests.length, 2)
  const dialog = view.root.findByProps({ role: 'dialog' })
  assert.ok(text(dialog).includes(commit))
  await act(async () => dialog.findAllByType('button').find((node) => text(node) === 'Sync to main').props.onClick())
  assert.deepEqual(requests[2].body, { commit, syncUnknown: true })
})

// Small spec: the ordinary manual check only refreshes registered repositories.
test('the registered plugin check does not check the Installer', async (t) => {
  const { button, headerText, requests } = await renderPanel(t, {
    repos: [{ id: 'demo', packageName: 'demo-plugin' }],
  })
  await act(async () => button('Check for updates').props.onClick())
  await act(async () => requests[0].respond({ ok: true, repos: [{ id: 'demo', packageName: 'demo-plugin' }] }))
  assert.deepEqual(requests.map(({ route }) => route), ['check'])
  assert.doesNotMatch(headerText(), /Installer is up to date/)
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
  assert.match(text(statusLine()), /Installer is up to date/)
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
