import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { runInNewContext } from 'node:vm'
import React from 'react'
import { act, create } from 'react-test-renderer'

// Exercise the real panel slot with a fake Host HTTP API. The progress poll is
// driven through the captured 1000 ms timer; every other route answers
// immediately unless a gate is installed for it.
const client = await readFile(new URL('../client.js', import.meta.url), 'utf8')
const zh = JSON.parse(await readFile(new URL('../locale/zh.json', import.meta.url), 'utf8'))
const REPO = { id: 'demo', packageName: 'dk-dsh-demo', source: 'tgz', installed: true, flags: { hasUpdate: true } }

async function renderPanel(t, { repos = [], locale = 'en', jobs = [] } = {}) {
  const requests = []
  let pageJobs = [...jobs]
  let pageRepos = repos
  let render
  const gates = new Map()
  const timers = []
  const ctx = {
    effect: (run, label) => { if (label.endsWith('main panel')) run() },
    slots: { inject: (_, run) => run(), register: (_, panel) => { render = panel } },
    locale: { register() {}, bind: () => (key) => locale === 'zh' ? zh[key] : undefined },
  }
  const fetch = async (url, options) => {
    const route = url.split('/').pop()
    const body = JSON.parse(options.body)
    const snapshot = pageJobs
    const gate = gates.get(route)
    if (gate !== undefined) { gates.delete(route); await gate.promise }
    requests.push({ route, body })
    if (route === 'list') {
      return Response.json({ ok: true, installer: { version: '1.2.3' }, repos: pageRepos, settings: { autoCheckMinutes: 0 } })
    }
    if (route === 'progress') return Response.json({ ok: true, jobs: snapshot })
    if (route === 'cancel') return Response.json({ ok: true })
    if (route === 'dismiss') {
      pageJobs = pageJobs.filter(job => job.resultId !== body.resultId)
      return Response.json({ ok: true, dismissed: true })
    }
    if (route === 'install') return Response.json({ ok: true, result: { application: 'applied' } })
    return Response.json({ ok: false, reason: 'operation-error' }, { status: 400 })
  }
  // Capture only the 1000 ms progress timer; the 6 s notice timer runs for real.
  const fakeSetTimeout = (cb, ms) => {
    if (ms === 1000) { timers.push(cb); return timers.length }
    return setTimeout(cb, ms)
  }
  runInNewContext(client, {
    window: { __ModuleLoader__: { load: ({ factory }) => factory(() => React).apply(ctx) } },
    document: { visibilityState: 'visible', addEventListener() {}, removeEventListener() {} },
    Date: { now: () => 100_000 },
    fetch, setTimeout: fakeSetTimeout, clearTimeout() {},
    setInterval: () => 0, clearInterval() {},
  })
  const settle = async () => {
    for (let i = 0; i < 8; i += 1) {
      await act(async () => { await new Promise((resolve) => setImmediate(resolve)) })
    }
  }
  let view
  await act(async () => { view = create(render()) })
  await settle()
  // The first progress poll is scheduled one interval after mount.
  const initial = timers.shift()
  assert.ok(initial, 'no initial progress poll scheduled')
  initial()
  await settle()
  t.after(async () => {
    if (view !== undefined) await act(async () => view.unmount())
  })
  const button = (label) => view.root.findAllByType('button').find((node) => text(node) === label)
  // Run the next scheduled progress poll.
  const poll = async (next) => {
    if (next !== undefined) pageJobs = next
    const fired = timers.shift()
    assert.ok(fired, 'no progress poll scheduled')
    fired()
    await settle()
  }
  return {
    get view() { return view }, button, poll, settle, gates, requests, timers,
    setRepos(next) { pageRepos = next },
  }
}

function text(node) {
  if (node === null || node === undefined) return ''
  if (typeof node === 'string') return node
  if (node.props?.['aria-hidden'] === 'true') return ''
  return node.children.map(text).filter(Boolean).join(' ')
}

// Regression: an orphan failure had no repository card and no way to close it.
test('closing the last orphan failure hides progress across polls', async t => {
  const panel = await renderPanel(t, { jobs: [{ id: 'gone', resultId: 'r1', phase: 'failed', packageName: 'demo' }] })
  const close = panel.button('×')
  assert.equal(close.props['aria-label'], 'Dismiss install result: demo')
  const stale = Promise.withResolvers()
  panel.gates.set('progress', stale)
  await panel.poll()
  await act(async () => close.props.onClick())
  assert.deepEqual(panel.requests.at(-1), { route: 'dismiss', body: { id: 'gone', resultId: 'r1' } })
  stale.resolve()
  await panel.settle()
  assert.doesNotMatch(text(panel.view.root), /Install progress/)
  await panel.poll()
  assert.doesNotMatch(text(panel.view.root), /Install progress/)
})

test('progress poll posts {} and shows every phase with done/total', async (t) => {
  const panel = await renderPanel(t, {
    repos: [REPO],
    jobs: [
      { id: 'a', repoId: 'demo', packageName: 'dk-dsh-demo', phase: 'queued', done: 0, total: 0, cancellable: true },
      { id: 'b', packageName: 'other', phase: 'downloading', done: 2, total: 5, cancellable: true },
      { id: 'c', packageName: 'third', phase: 'packing', done: 1, total: 3, cancellable: true },
      { id: 'd', packageName: 'fourth', phase: 'installing', done: 0, total: 0, cancellable: false },
    ],
  })
  assert.ok(panel.requests.some((entry) => entry.route === 'progress' && JSON.stringify(entry.body) === '{}'))
  let body = text(panel.view.root)
  for (const label of ['Install progress', 'Queued', 'Downloading', 'Packing', 'Installing', '2/5', '1/3']) {
    assert.ok(body.includes(label), `missing ${label}`)
  }
  // Cancel only for cancellable running phases: queued, downloading, packing.
  assert.equal(panel.view.root.findAllByType('button').filter((node) => text(node) === 'Cancel install').length, 3)
  await panel.poll([{ id: 'd', packageName: 'fourth', phase: 'done', done: 1, total: 1, cancellable: false }])
  assert.match(text(panel.view.root), /Done/)
  // A failed job keeps its safe reason; cancelled stays marked until the next poll.
  await panel.poll([{ id: 'e', packageName: 'fifth', phase: 'failed', done: 0, total: 0, cancellable: false, error: 'clone-failed' }])
  assert.match(text(panel.view.root), /Failed/)
  assert.match(text(panel.view.root), /git clone failed/)
  await panel.poll([{ id: 'f', packageName: 'sixth', phase: 'cancelled', done: 0, total: 0, cancellable: false }])
  assert.match(text(panel.view.root), /Cancelled/)
  // A cancelled job's card offers the normal install/update action, not Retry.
  assert.equal(panel.button('Retry'), undefined)
})

test('Chinese locale labels each phase through the locale table', async (t) => {
  const panel = await renderPanel(t, {
    locale: 'zh',
    repos: [{ id: 'demo', packageName: 'dk-dsh-demo', source: 'tgz', installed: true }],
    jobs: [
      { id: 'a', packageName: 'demo', phase: 'queued', done: 0, total: 0, cancellable: true },
      { id: 'b', packageName: 'demo2', phase: 'downloading', done: 1, total: 4, cancellable: true },
      { id: 'c', packageName: 'demo3', phase: 'packing', done: 2, total: 3, cancellable: true },
      { id: 'd', packageName: 'demo4', phase: 'installing', done: 1, total: 2, cancellable: true },
      { id: 'e', packageName: 'demo5', phase: 'failed', done: 0, total: 0, cancellable: false, error: 'pack-failed' },
      { id: 'f', packageName: 'demo6', phase: 'cancelled', done: 0, total: 0, cancellable: false },
      { id: 'g', packageName: 'demo7', phase: 'done', done: 1, total: 1, cancellable: false },
    ],
  })
  const body = text(panel.view.root)
  for (const label of ['安装进度', '排队中', '下载中', '打包中', '安装中', '失败', '已取消', '已完成',
    '1/4', '2/3', '1/2', '取消安装', 'npm pack 执行失败']) {
    assert.ok(body.includes(label), `missing ${label}`)
  }
  // The locale table itself carries the Chinese labels used by the panel.
  const expected = {
    progressTitle: '安装进度', phaseQueued: '排队中', phaseDownloading: '下载中',
    phasePacking: '打包中', phaseInstalling: '安装中', phaseFailed: '失败',
    phaseCancelled: '已取消', phaseDone: '已完成', cancelJob: '取消安装',
  }
  const zhTable = JSON.parse(await readFile(new URL('../locale/zh.json', import.meta.url), 'utf8'))
  for (const [key, label] of Object.entries(expected)) {
    assert.equal(zhTable[key], label, `locale/zh.json ${key}`)
  }
  const enTable = JSON.parse(await readFile(new URL('../locale/en.json', import.meta.url), 'utf8'))
  assert.equal(enTable.phaseDownloading, 'Downloading')
  assert.equal(enTable.progressTitle, 'Install progress')
})

test('cancel posts the job id once and stays disabled until the next poll', async (t) => {
  const panel = await renderPanel(t, {
    jobs: [{ id: 'job-1', packageName: 'demo', phase: 'downloading', done: 1, total: 9, cancellable: true }],
  })
  const gate = Promise.withResolvers()
  panel.gates.set('cancel', gate)
  const cancel = panel.button('Cancel install')
  let press
  await act(async () => { press = cancel.props.onClick() })
  // The request is held at the gate; the button is already disabled.
  assert.equal(panel.button('Cancelling…').props.disabled, true)
  // A second click while the request is in flight is ignored.
  await act(async () => panel.button('Cancelling…').props.onClick())
  await act(async () => { gate.resolve(); await press })
  const cancels = panel.requests.filter((entry) => entry.route === 'cancel')
  assert.equal(cancels.length, 1)
  assert.deepEqual(cancels[0].body, { id: 'job-1' })
  await panel.settle()
  await panel.poll([{ id: 'job-1', packageName: 'demo', phase: 'cancelled', done: 1, total: 9, cancellable: false }])
  assert.match(text(panel.view.root), /Cancelled/)
  assert.equal(panel.button('Cancel install'), undefined)
})

test('failed job shows a safe localized reason and retries once from its card', async (t) => {
  const panel = await renderPanel(t, {
    repos: [REPO],
    jobs: [{
      id: 'job-2', repoId: 'demo', packageName: 'dk-dsh-demo', phase: 'failed', done: 0, total: 0,
      cancellable: false, error: 'pack-failed',
    }],
  })
  const body = text(panel.view.root)
  // The panel row shows the failure without a retry; the card owns Retry.
  const row = panel.view.root.findByProps({ role: 'listitem' })
  assert.match(text(row), /Failed/)
  assert.match(text(row), /npm pack failed/)
  assert.equal(row.findAllByType('button').length, 0)
  assert.equal(panel.button('Cancel install'), undefined)
  const retry = panel.button('Retry')
  assert.ok(retry)
  await act(async () => { retry.props.onClick() })
  await panel.settle()
  const installs = panel.requests.filter((entry) => entry.route === 'install')
  assert.equal(installs.length, 1)
  assert.deepEqual(installs[0].body, { id: 'demo' })
})

test('cancelled job leaves the normal Update action available on its card', async (t) => {
  const panel = await renderPanel(t, {
    repos: [REPO],
    jobs: [{ id: 'c1', repoId: 'demo', packageName: 'dk-dsh-demo', phase: 'cancelled', done: 1, total: 4, cancellable: false }],
  })
  const body = text(panel.view.root)
  assert.match(body, /Cancelled/)
  // No retry affordance for a cancellation; the card keeps its Update button.
  assert.equal(panel.button('Retry'), undefined)
  await act(async () => { panel.button('Update').props.onClick() })
  await panel.settle()
  const installs = panel.requests.filter((entry) => entry.route === 'install')
  assert.equal(installs.length, 1)
  assert.deepEqual(installs[0].body, { id: 'demo' })
})

test('failed install card includes the diagnostic tail in a collapsed disclosure', async t => {
  const panel = await renderPanel(t, { repos: [REPO], jobs: [{
    id: 'demo', repoId: 'demo', packageName: 'dk-dsh-demo', phase: 'failed',
    error: 'install-failed', detail: `Missing export\n${'x'.repeat(400)}\nrestored 0.0.28`,
  }] })
  const card = panel.view.root.findByProps({ 'data-phase': 'failed', className: 'dki-note dki-progress-inline dki-note-error' })
  assert.match(text(card.findByProps({ role: 'alert' })), /Missing export/)
  assert.match(text(card.findByType('details')), /restored 0.0.28/)
  assert.ok(!card.findByType('details').props.open)
})

test('failure keeps only a short single-line detail', async (t) => {
  const panel = await renderPanel(t, {
    locale: 'zh',
    repos: [{ id: 'demo', packageName: 'dk-dsh-demo', source: 'tgz', installed: true }],
    jobs: [{
      id: 'job-3', packageName: 'demo', phase: 'failed', done: 0, total: 0, cancellable: false,
      error: { reason: 'build-failed', detail: `npm ERR!\n${'x'.repeat(4000)}` },
    }],
  })
  const body = text(panel.view.root)
  assert.match(body, /构建命令执行失败/)
  assert.doesNotMatch(body, /\n/)
  assert.ok(body.length < 900, `body too long: ${body.length}`)
})

test('batch lists every job and reopening resumes from server state', async (t) => {
  const batch = [
    { id: 'one', packageName: 'a', phase: 'queued', done: 0, total: 0, cancellable: true },
    { id: 'two', packageName: 'b', phase: 'downloading', done: 3, total: 8, cancellable: true },
    { id: 'three', packageName: 'c', phase: 'failed', done: 0, total: 0, cancellable: false, error: 'clone-failed' },
  ]
  const panel = await renderPanel(t, { jobs: batch })
  assert.equal(panel.view.root.findAllByProps({ role: 'listitem' }).length, 3)
  await act(async () => panel.view.unmount())
  const reopened = await renderPanel(t, { jobs: batch })
  assert.equal(reopened.view.root.findAllByProps({ role: 'listitem' }).length, 3)
  assert.match(text(reopened.view.root), /3\/8/)
  assert.match(text(reopened.view.root), /git clone failed/)
})
