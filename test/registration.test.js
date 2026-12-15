import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { runInNewContext } from 'node:vm'
import React from 'react'
import { act, create } from 'react-test-renderer'

// Exercise the real panel via its public slot, substituting the host services and HTTP API.
async function renderPanel(t, repos = [], settings = {}, suggestionOverride) {
  const suggestions = suggestionOverride ?? ['alpha', 'beta'].map((packageName) => ({
    packageName, spec: `file:${packageName}`, found: true, url: `https://example.com/${packageName}.git`,
  }))
  const requests = []
  let panel
  const ctx = {
    effect: (run, label) => { if (label.endsWith('main panel')) run() },
    slots: { inject: (_, run) => run(), register: (_, render) => { panel = render } },
    locale: { register() {}, bind: () => () => undefined },
  }
  const fetch = async (url, options) => {
    switch (url.split('/').pop()) {
      case 'list': return Response.json({ ok: true, repos, settings })
      case 'scan': return Response.json({ ok: true, suggestions })
      case 'install':
      case 'build-command':
      case 'update-all':
      case 'register': {
        const { promise, resolve } = Promise.withResolvers()
        requests.push({ route: url.split('/').pop(), ...JSON.parse(options.body), respond: (body) => resolve(Response.json(body)) })
        return promise
      }
      default: throw new Error(`Unexpected route: ${url}`)
    }
  }
  runInNewContext(await readFile(new URL('../client.js', import.meta.url), 'utf8'), {
    window: { __ModuleLoader__: { load: ({ factory }) => factory(() => React).apply(ctx) } },
    fetch, setTimeout, clearTimeout,
  })
  let view
  await act(async () => { view = create(panel()) })
  t.after(() => act(() => view.unmount()))
  const buttons = () => view.root.findAllByType('button')
  const button = (label) => buttons().find((node) => visibleText(node) === label)
  const rows = () => view.root.findAllByProps({ className: 'dki-suggestion' })
  const rowButton = (i) => rows()[i].findByType('button')
  const formButton = () => view.root.findByProps({ type: 'submit' })
  const urlInput = () => view.root.findByType('form').findAllByType('input')[0]
  const branchInput = () => view.root.findByType('form').findAllByType('input')[1]

  return { view, suggestions, requests, button, rows, rowButton, formButton, urlInput, branchInput }
}

async function openPanel(t) {
  const { view, suggestions, requests, button, rows, rowButton, formButton, urlInput, branchInput } = await renderPanel(t)
  await act(async () => button('Register a repository').props.onClick())
  await act(async () => urlInput().props.onChange({ target: { value: 'draft' } }))
  await act(async () => button('Scan installed plugins').props.onClick())
  return { view, suggestions, requests, rows, rowButton, formButton, urlInput, branchInput }
}

// Small spec: the compact list keeps routine technical data behind a disclosure.
// Model the native closed-details visibility rule, not browser layout.
function visibleText(node) {
  if (typeof node === 'string') return node
  // Label stacks keep an aria-hidden twin so the button width never changes; it is not content.
  if (node.props?.['aria-hidden'] === 'true') return ''
  const children = node.type === 'details' && !node.props.open
    ? node.children.filter((child) => child.type === 'summary') : node.children
  return (children ?? []).map(visibleText).filter(Boolean).join(' ')
}

test('a suggestion without a remote URL registers its local checkout with a branch', async (t) => {
  const suggestion = {
    packageName: 'local-plugin', spec: 'file:/tmp/local-plugin', found: false,
    checkout: '/tmp/local-plugin', branch: 'release', url: undefined,
  }
  const { button, rows, rowButton, requests } = await renderPanel(t, [], {}, [suggestion])
  await act(async () => button('Register a repository').props.onClick())
  await act(async () => button('Scan installed plugins').props.onClick())
  assert.equal(rows().length, 1)
  const action = rowButton(0)
  assert.equal(visibleText(action), 'Register local repository')
  await act(async () => action.props.onClick())
  assert.equal(requests[0].route, 'register')
  assert.deepEqual(
    { path: requests[0].path, branch: requests[0].branch, buildCommand: requests[0].buildCommand },
    { path: '/tmp/local-plugin', branch: 'release', buildCommand: '' },
  )
  await act(async () => requests[0].respond({ ok: true, repo: { packageName: 'local-plugin' } }))

  // A .tgz found by the scan is not offered as a registration source anymore.
  const archive = { packageName: 'tgz-plugin', spec: 'file:/tmp/tgz-plugin.tgz', found: false, tarball: '/tmp/tgz-plugin.tgz' }
  const second = await renderPanel(t, [], {}, [archive])
  await act(async () => second.button('Register a repository').props.onClick())
  await act(async () => second.button('Scan installed plugins').props.onClick())
  assert.equal(second.rows().length, 1)
  assert.equal(second.rows()[0].findAllByType('button').length, 0)
})

test('local cards state the selected branch and that worktree changes are ignored', async (t) => {
  const commit = 'a'.repeat(40)
  const repo = {
    id: 'local', packageName: 'local-plugin', source: 'local-git', path: '/tmp/local-plugin',
    branch: 'main', packageVersion: '0.1.0', installedVersion: '0.1.0', installed: true, status: 'current', dirty: true,
    flags: { canInstall: true },
    lastInstall: { at: '2026-01-02T03:04:05.000Z', version: '0.1.0', commit, dirty: true },
  }
  const { view } = await renderPanel(t, [repo])
  const card = view.root.findByType('article')
  const summary = visibleText(card)
  assert.ok(summary.includes('Local branch'), summary)
  assert.ok(summary.includes('The working tree has uncommitted changes. They are ignored'), summary)
  assert.ok(summary.includes('This legacy install includes uncommitted working-tree changes'), summary)
  const details = card.findByType('details').children.map(visibleText).join(' ')
  assert.ok(details.includes('Local git'), details)
  assert.ok(details.includes('main'), details)
  assert.ok(details.includes(commit), details)
  assert.match(details, /Update method.*Builds the selected local branch/)
})

test('a mismatched archive distinguishes installed and source versions and offers a per-source build setting', async t => {
  const { view, requests } = await renderPanel(t, [{
    id: 'local', packageName: 'demo', source: 'local-git', installed: true, status: 'update-unknown',
    installedVersion: '2.0.3', packageVersion: '2.0.4', archiveMismatch: true, buildSuggested: true,
  }])
  const card = view.root.findByType('article')
  assert.match(visibleText(card), /v2\.0\.3 Source version v2\.0\.4 Install record mismatch/)
  assert.match(visibleText(card), /Build script detected/)
  assert.match(card.findByType('details').children.map(visibleText).join(' '), /Runtime Not verified/)
  await act(async () => card.findByType('form').props.onSubmit({ preventDefault() {}, currentTarget: {
    elements: { buildCommand: { value: 'npm run build' } },
  } }))
  assert.equal(requests[0].route, 'build-command')
  assert.equal(requests[0].id, 'local')
  assert.equal(requests[0].buildCommand, 'npm run build')
  await act(async () => requests[0].respond({ ok: true }))
})

test('repository details stay available without crowding the update action', async (t) => {
  const repo = {
    id: 'alpha', packageName: 'alpha-plugin', installed: true, packageVersion: '1.2.0',
    installedVersion: '1.2.0', status: 'update-available', flags: { hasUpdate: true, canInstall: true },
    dir: '/cache/alpha', buildCommand: 'npm run build',
  }
  const { view } = await renderPanel(t, [repo])
  const card = view.root.findByType('article')
  const summary = visibleText(card)
  for (const text of ['alpha-plugin', 'v1.2.0', 'Remote update', 'Remote branch', 'Update', 'Details and actions']) assert.ok(summary.includes(text), text)
  const details = card.findByType('details')
  assert.match(details.children.map(visibleText).join(' '), /Update method.*Fetches the remote branch/)
  for (const text of [repo.dir, repo.buildCommand, 'Uninstall', 'Remove from list']) {
    assert.ok(!summary.includes(text), text)
    assert.ok(details.children.some((child) => visibleText(child).includes(text)), text)
  }
})

test('repository shows a pending restart without suggesting a reinstall', async (t) => {
  const { view, button } = await renderPanel(t, [{
    id: 'beta', packageName: 'beta-plugin', installed: true, status: 'current', restartPending: true,
    flags: { canInstall: true },
    lastInstall: { version: '1.0.0', application: 'restart-required', restartReason: 'unmanaged-plugin' },
  }])
  const card = view.root.findByType('article')
  const summary = visibleText(card)
  assert.match(summary, /No update found/)
  assert.match(summary, /Quit and reopen DeepSeek Harness/)
  assert.doesNotMatch(summary, /unmanaged-plugin/)
  assert.doesNotMatch(button('Reinstall').props.className, /dki-btn-primary/)
})

test('repository shows check errors but keeps restart history under details', async (t) => {
  const { view } = await renderPanel(t, [{
    id: 'beta', packageName: 'beta-plugin', installed: true, status: 'error', restartPending: false,
    lastCheck: { error: 'Network unavailable' },
    lastInstall: { version: '1.0.0', application: 'restart-required', restartReason: 'unmanaged-plugin' },
  }])
  const card = view.root.findByType('article')
  const summary = visibleText(card)
  assert.match(summary, /Network unavailable/)
  assert.doesNotMatch(summary, /restart|unmanaged-plugin/)
  const details = card.findByType('details').findByType('dl')
  assert.match(visibleText(details), /Last install.*Restart was required.*unmanaged-plugin/)
})

test('manual install requiring restart explains the next step', async (t) => {
  const { view, requests, button } = await renderPanel(t, [{
    id: 'alpha', packageName: 'alpha-plugin', status: 'not-installed', flags: { canInstall: true },
  }])
  await act(async () => button('Install').props.onClick())
  assert.equal(requests[0].route, 'install')
  await act(async () => requests[0].respond({ ok: true, result: { application: 'restart-required' } }))
  assert.match(visibleText(view.root.findByProps({ role: 'status' })), /Quit and reopen DeepSeek Harness.*No reinstall needed/)
})

// Small spec: one click refreshes remote commits and reports the full batch outcome.
test('one-click update runs even with no cached updates and reports partial results', async (t) => {
  const { view, requests, button } = await renderPanel(t, [{
    id: 'alpha', packageName: 'alpha-plugin', installed: true, batchEligible: true,
    status: 'current', flags: { hasUpdate: false, canInstall: true },
  }])
  const action = button('Update all')
  assert.equal(action?.props.disabled, false)
  await act(async () => action.props.onClick())
  assert.deepEqual(requests.map((request) => request.route), ['update-all'])
  assert.equal(button('Check for updates').props.disabled, true)
  assert.equal(button('Reinstall').props.disabled, true)
  assert.match(visibleText(view.root.findByProps({ role: 'status' })), /Checking and updating/)

  await act(async () => requests[0].respond({
    ok: true, updated: [
      { packageName: 'alpha-plugin', application: 'restart-required', source: 'git' },
      { packageName: 'local-plugin', application: 'applied', source: 'local-git' },
    ], current: 0,
    skipped: [], failed: [{ packageName: 'beta-plugin', source: 'tgz', reason: 'fetch-failed' }],
  }))
  const summary = visibleText(view.root.findByProps({ role: 'status' }))
  assert.match(summary, /Updated: 2/)
  assert.match(summary, /Restart required: 1/)
  assert.match(summary, /Remote branch: 1.*Local branch: 1/)
  assert.match(summary, /Quit and reopen DeepSeek Harness.*No reinstall needed/)
  assert.match(summary, /beta-plugin \(Local archive\).*Fetching the remote branch failed/)
  assert.equal(button('Update all').props.disabled, false)
})

test('cards mark how each source is updated', async (t) => {
  const common = { installed: true, status: 'update-available', flags: { hasUpdate: true, canInstall: true } }
  const { view } = await renderPanel(t, [
    { ...common, id: 'remote', packageName: 'remote-plugin', source: 'git', url: 'https://example.com/remote.git', branch: 'main' },
    { ...common, id: 'local', packageName: 'local-plugin', source: 'local-git', path: '/tmp/local-plugin', branch: 'release' },
    { ...common, id: 'archive', packageName: 'archive-plugin', source: 'tgz', path: '/tmp/archive-plugin.tgz' },
  ])
  const cards = view.root.findAllByType('article')
  const summary = cards.map(visibleText)
  assert.match(summary[0], /Remote update.*Remote branch/)
  assert.match(summary[1], /Local branch update.*Local branch/)
  assert.match(summary[2], /Archive update.*Local archive/)
  const details = cards.map((card) => card.findByType('details').children.map(visibleText).join(' '))
  assert.match(details[0], /Update method.*Fetches the remote branch/)
  assert.match(details[1], /Update method.*Builds the selected local branch/)
  assert.match(details[2], /Update method.*Compares the archive digest/)
})

// Small regression: one Register click used to mark every scan result as registering.
test('registration feedback stays with the selected scan result', async (t) => {
  const { suggestions, requests, rows, rowButton, formButton, urlInput } = await openPanel(t)
  const otherLabel = rowButton(0).children.join('')
  await act(async () => rowButton(1).props.onClick())
  assert.deepEqual(requests.map((request) => request.url), [suggestions[1].url])
  assert.deepEqual(rowButton(1).children, ['Registering…'])
  assert.equal(rowButton(1).props.disabled, true)
  assert.deepEqual(rowButton(0).children, [otherLabel])
  assert.deepEqual(formButton().children, ['Register'])

  await act(async () => requests[0].respond({ ok: true, repo: { packageName: 'beta' } }))
  assert.equal(rows().length, 1)
  assert.ok(rows()[0].findByProps({ className: 'dki-suggestion-title' }).children.includes('alpha'))
  assert.equal(rowButton(0).props.disabled, false)
  assert.equal(urlInput().props.value, 'draft')
})

// Small regression: manual registration used to offer only a free-text command.
for (const [label, expected] of [
  ['Use default: npm run bundle', ''],
  ['npm run build', 'npm run build'],
  ['pnpm build', 'pnpm build'],
  ['yarn build', 'yarn build'],
  ['Custom command', 'npm run compile'],
]) {
  test(`manual registration submits the selected build option: ${label}`, async (t) => {
    const { view, requests, button, urlInput } = await renderPanel(t, [], { defaultBuildCommand: 'npm run bundle' })
    await act(async () => button('Register a repository').props.onClick())
    const form = view.root.findByType('form')
    const select = form.findByType('select')
    const option = (text) => select.findAllByType('option').find((item) => item.children.join('') === text)
    const change = (control, value) => act(async () => control.props.onChange({ target: { value } }))
    await change(urlInput(), 'https://example.com/demo.git')
    await change(select, option('Custom command').props.value)
    const customLabel = form.findAllByType('label').find((item) => item.children.includes('Custom command'))
    const custom = form.findByProps({ id: customLabel.props.htmlFor })
    if (label === 'Custom command') {
      await change(custom, '   ')
      await act(async () => form.props.onSubmit({ preventDefault() {} }))
      assert.equal(requests.length, 0, 'a blank custom command must not silently use the default')
    }
    await change(custom, 'npm run compile')
    await change(select, option(label).props.value)
    await act(async () => form.props.onSubmit({ preventDefault() {} }))
    assert.deepEqual(requests.map((r) => r.buildCommand), [expected])
    assert.equal(requests[0].branch, 'main')
    await act(async () => requests[0].respond({ ok: true, repo: { packageName: 'demo' } }))
  })
}

test('manual registration sends the selected branch for local git repositories too', async (t) => {
  const { view, requests, button, urlInput, branchInput } = await renderPanel(t)
  await act(async () => button('Register a repository').props.onClick())
  await act(async () => urlInput().props.onChange({ target: { value: '/tmp/local-plugin' } }))
  await act(async () => branchInput().props.onChange({ target: { value: 'release' } }))
  await act(async () => view.root.findByType('form').props.onSubmit({ preventDefault() {} }))
  assert.deepEqual(
    { path: requests[0].path, branch: requests[0].branch, buildCommand: requests[0].buildCommand },
    { path: '/tmp/local-plugin', branch: 'release', buildCommand: '' },
  )
  await act(async () => requests[0].respond({ ok: true, repo: { packageName: 'local-plugin' } }))
})

// Small regression: manual registration must not set any scan result to registering.
test('manual registration can be retried without discarding scan results', async (t) => {
  const { view, requests, rows, rowButton, formButton, urlInput } = await openPanel(t)
  const submit = () => view.root.findByType('form').props.onSubmit({ preventDefault() {} })
  const labels = () => rows().map((_, i) => rowButton(i).children.join(''))
  const initialLabels = labels()
  const select = view.root.findByType('select')
  const selected = select.findAllByType('option').find((option) => option.props.value === select.props.value)
  assert.deepEqual(selected.children, ['Use default: no extra build command'])
  await act(async () => submit())
  assert.equal(requests[0].buildCommand, '')
  assert.deepEqual(formButton().children, ['Registering…'])
  assert.deepEqual(labels(), initialLabels)
  await act(async () => requests[0].respond({ ok: false, reason: 'timeout' }))
  assert.equal(formButton().props.disabled, false)
  assert.equal(urlInput().props.value, 'draft')
  assert.deepEqual(labels(), initialLabels)
  await act(async () => submit())
  await act(async () => requests[1].respond({ ok: true, repo: { packageName: 'alpha' } }))
  assert.equal(view.root.findAllByType('form').length, 0)
  assert.equal(rows().length, 1)
  assert.ok(rows()[0].findByProps({ className: 'dki-suggestion-title' }).children.includes('beta'))
})
