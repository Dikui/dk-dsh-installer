import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { runInNewContext } from 'node:vm'
import React from 'react'
import { act, create } from 'react-test-renderer'

const client = await readFile(new URL('../client.js', import.meta.url), 'utf8')
const sha = '1234567890abcdef1234567890abcdef12345678'
const nextSha = 'abcdef1234567890abcdef1234567890abcdef12'

function text(node) {
  if (typeof node === 'string') return node
  if (node.props?.['aria-hidden'] === 'true') return ''
  return (node.children ?? []).map(text).filter(Boolean).join(' ')
}

async function renderPanel(t, { items, githubAuth }) {
  const requests = []
  let trackingItems = items
  let render
  const ctx = {
    effect: (run, label) => { if (label.endsWith('main panel')) run() },
    slots: { inject: (_, run) => run(), register: (_, panel) => { render = panel } },
    locale: { register() {}, bind: () => () => undefined },
  }
  const fetch = async (url, options) => {
    if (url.endsWith('/tracking/list')) {
      return Response.json({
        ok: true,
        profile: { name: 'desktop', dir: '/profiles/desktop' },
        items: trackingItems,
        ...(githubAuth === undefined ? {} : { githubAuth }),
      })
    }
    if (url.endsWith('/list')) {
      return Response.json({
        ok: true,
        repos: [],
        installer: { version: '0.0.19', status: 'unchecked' },
        settings: { autoCheckMinutes: 0 },
        ...(githubAuth === undefined ? {} : { githubAuth }),
      })
    }
    const { promise, resolve } = Promise.withResolvers()
    requests.push({
      route: url.split('/').slice(-2).join('/'),
      body: JSON.parse(options.body),
      respond(body) {
        if (Array.isArray(body.items)) trackingItems = body.items
        resolve(Response.json(body))
      },
    })
    return promise
  }
  runInNewContext(client, {
    window: { __ModuleLoader__: { load: ({ factory }) => factory(() => React).apply(ctx) } },
    document: { visibilityState: 'visible', addEventListener() {}, removeEventListener() {} },
    Date: { now: () => 100_000 },
    fetch, setTimeout, clearTimeout, setInterval: () => {}, clearInterval() {},
  })
  let view
  await act(async () => { view = create(render()) })
  t.after(() => act(() => view.unmount()))
  const button = (label) => view.root.findAllByType('button').find((node) => text(node) === label)
  return { view, button, requests, setItems: (next) => { trackingItems = next } }
}

function item(overrides = {}) {
  return {
    packageName: 'dk-dsh-demo',
    version: '0.0.1',
    spec: 'file:/packs/dk-dsh-demo-0.0.1.tgz',
    path: '/packs/dk-dsh-demo-0.0.1.tgz',
    enabled: false,
    suggestedRepository: 'acme/dk-dsh-demo',
    tracking: {
      id: 'tracking-1',
      repository: 'acme/dk-dsh-demo',
      branch: 'main',
      registeredAt: '2026-01-02T03:04:05.000Z',
      lastCheck: { at: '2026-01-02T03:04:05.000Z', status: 'update-available', sha, version: '0.0.2' },
      candidate: { sha, version: '0.0.2' },
      localChanged: false,
      restartPending: false,
    },
    ...overrides,
  }
}

test('the tracking card confirms the full commit and version change before installing', async (t) => {
  const { view, button, requests } = await renderPanel(t, { items: [item()] })
  assert.match(text(view.root.findByType('article')), /Upstream version is newer/)
  await act(async () => button('Install confirmed commit').props.onClick())
  const dialog = () => view.root.findByProps({ role: 'dialog' })
  const confirmation = text(dialog())
  assert.match(confirmation, /dk-dsh-demo/)
  assert.match(confirmation, /acme\/dk-dsh-demo@main/)
  assert.match(confirmation, /Installed: v0\.0\.1/)
  assert.match(confirmation, /Upstream: v0\.0\.2/)
  assert.ok(confirmation.includes(sha), 'the full commit must be shown')
  assert.equal(requests.length, 0)

  await act(async () => button('Cancel').props.onClick())
  assert.equal(view.root.findAllByType('dialog').length, 0)
  assert.equal(requests.length, 0)

  await act(async () => button('Install confirmed commit').props.onClick())
  await act(async () => dialog().findAllByType('button').find((node) => text(node) === 'Install this commit').props.onClick())
  assert.equal(requests[0].route, 'tracking/install')
  assert.deepEqual(requests[0].body, { packageName: 'dk-dsh-demo', sha })
  await act(async () => requests[0].respond({
    ok: true,
    saved: true,
    effective: 'restart-required',
    application: 'restart-required',
    items: [item({
      version: '0.0.2',
      tracking: {
        ...item().tracking,
        lastCheck: { at: '2026-01-02T03:04:05.000Z', status: 'same-commit', sha, version: '0.0.2' },
        candidate: undefined,
        lastInstall: { at: '2026-01-02T03:04:05.000Z', sha, version: '0.0.2', application: 'restart-required' },
        restartPending: true,
      },
    })],
  }))
  const status = text(view.root.findByProps({ role: 'status' }))
  assert.match(status, /New package saved/)
  assert.match(status, /Restart DeepSeek Harness/)
  assert.doesNotMatch(status, /Effective now/)
})

test('the tracking card registers a suggested repository offline and then offers a check', async (t) => {
  const { view, button, requests } = await renderPanel(t, { items: [item({ tracking: undefined })] })
  assert.match(text(view.root.findByType('article')), /Manifest suggestion: acme\/dk-dsh-demo/)
  await act(async () => button('Save upstream').props.onClick())
  const form = view.root.findAllByType('form').find((node) => node.props.onSubmit !== undefined)
  assert.equal(form.findAllByType('input')[0].props.value, 'acme/dk-dsh-demo')
  await act(async () => { void form.props.onSubmit({ preventDefault() {} }) })
  assert.equal(requests[0].route, 'tracking/register')
  assert.deepEqual(requests[0].body, {
    packageName: 'dk-dsh-demo', repository: 'acme/dk-dsh-demo', branch: 'main',
  })
  await act(async () => requests[0].respond({
    ok: true,
    items: [item()],
  }))
  assert.equal(button('Save upstream'), undefined)
  assert.ok(button('Check upstream'))
})

test('a tracking check shows its failure and never presents the old commit for installation', async (t) => {
  const failed = item({
    tracking: {
      ...item().tracking,
      lastCheck: {
        at: '2026-01-02T03:04:05.000Z', status: 'rate-limited',
        rateLimitReset: '2026-01-02T03:10:00.000Z', error: 'GitHub API rate limit reached (HTTP 403)',
      },
      candidate: undefined,
    },
  })
  const { view, button, requests } = await renderPanel(t, { items: [failed] })
  const summary = text(view.root.findByType('article'))
  assert.match(summary, /GitHub rate limit reached/)
  assert.match(summary, /Requests can resume after/)
  assert.match(summary, /Open settings/)
  assert.equal(button('Install confirmed commit'), undefined)
  await act(async () => { void button('Check upstream').props.onClick() })
  assert.equal(requests[0].route, 'tracking/check')
  assert.deepEqual(requests[0].body, { packageName: 'dk-dsh-demo' })
  await act(async () => requests[0].respond({ ok: true, items: [failed] }))
})

test('only settings shows the configured GitHub token source and quota', async (t) => {
  const reference = '/home/example/.dsh/dk-dsh-installer/github-token'
  const { view, button } = await renderPanel(t, {
    items: [item()],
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
    items: [item()],
    githubAuth: { authenticated: false, anonymousLimit: 60, authenticatedLimit: 5000 },
  })
  assert.doesNotMatch(text(view.root), /GitHub token|60\/hour|DSH_INSTALLER_GITHUB_TOKEN/)
  await act(async () => button('Settings').props.onClick())
  assert.match(text(view.root), /60\/hour/)
  assert.match(text(view.root), /DSH_INSTALLER_GITHUB_TOKEN/)
})

test('the tracking group is a collapsed section under the repositories list', async (t) => {
  const { view } = await renderPanel(t, { items: [item()] })
  const details = view.root.findAllByType('details')
  assert.equal(details.length, 1)
  assert.equal(details[0].props.open, undefined, 'the group starts collapsed')
  const summary = details[0].findByType('summary')
  assert.match(text(summary), /Installed plugins · Track upstream\s+· 1/)
  assert.match(text(summary), /1 updates/)
  assert.equal(details[0].findAllByType('article').length, 1, 'the cards stay inside the group')
  const scroll = view.root.findAllByType('div').find((node) => node.props.className === 'dki-scroll')
  assert.ok(scroll, 'the panel scrolls its content')
  assert.equal(scroll.findByType('details'), details[0], 'the group stays inside the scroll region')
})
