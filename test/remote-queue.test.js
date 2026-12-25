import test from 'node:test'
import assert from 'node:assert/strict'
import { trackingFixture, trackingCommit, githubServer, serverOperations, REPOSITORY, PACKAGE } from './tracking-fixture.js'

// Regression: a prebuilt navigation client was blocked just because prepack existed.
async function setup(t, commit, intercept) {
  const f = await trackingFixture(t)
  const server = githubServer({ commit })
  const ops = serverOperations(f, { fetch: (url, init) => intercept?.(url, init) ?? server.fetch(url, init) })
  await ops.settings({ ...f.store.settings(), githubMode: 'api' })
  await f.store.add({ id: 'nav', packageName: PACKAGE, source: 'git', url: `https://github.com/${REPOSITORY}.git`, branch: 'main' })
  return { f, ops, server }
}
const prebuilt = { scripts: { prepack: 'exit 42' }, exports: { '.': './index.js', './client': './lib/client.js' } }

// Regression: the progress panel retained a failed install after repository removal.
test('removing a repository clears its failed install', async t => {
  const { ops } = await setup(t, trackingCommit({ version: '0.0.25', manifestPatch: prebuilt }))
  await assert.rejects(ops.install('nav'), { code: 'missing-runtime-entry' })
  assert.equal(ops.progress().jobs[0].phase, 'failed')
  await ops.remove('nav')
  assert.deepEqual(ops.progress().jobs, [])
})

test('dismiss clears only the selected result, never a retry', async t => {
  const { ops, f } = await setup(t, trackingCommit({ version: '0.0.25', manifestPatch: prebuilt }))
  await assert.rejects(ops.install('nav'), { code: 'missing-runtime-entry' })
  const [first] = ops.progress().jobs
  const retry = ops.install('nav')
  assert.equal(ops.dismiss('nav', first.resultId).dismissed, false)
  await assert.rejects(retry, { code: 'missing-runtime-entry' })
  assert.equal(ops.dismiss('nav', first.resultId).dismissed, false)
  assert.equal(ops.dismiss('nav', ops.progress().jobs[0].resultId).dismissed, true)
  assert.deepEqual(ops.progress().jobs, [])
  assert.ok(f.store.find('nav'))
})

test('a rejected manager install retains redacted diagnostics until retry succeeds', async t => {
  const { f, ops } = await setup(t, trackingCommit({ version: '0.0.29' }))
  const install = f.manager.installBundle
  const url = new URL('https://example.org/pkg')
  url.username = 'user'
  url.password = 'fake'
  url.searchParams.set('token', 'fake')
  f.manager.installBundle = async () => ({ application: 'failed', error: {
    code: 'activation', detail: ['Missing export ./policy', url.href, 'Authorization: Bearer fake',
      '_authToken=fake', 'x'.repeat(400) + ' end'].join('\n'),
  } })
  await assert.rejects(ops.install('nav'), { code: 'install-failed' })
  const [job] = ops.progress().jobs
  assert.equal(job.error, 'install-failed')
  assert.match(job.detail, /activation: Missing export .*policy/)
  assert.match(job.detail, / end$/)
  assert.doesNotMatch(JSON.stringify(job), /fake/)
  f.manager.installBundle = install
  await ops.install('nav')
  assert.deepEqual(ops.progress().jobs, [])
})

test('remote update shows the enable diagnostic and restoration, not successful pnpm output', async t => {
  const { f, ops, server } = await setup(t, trackingCommit({ version: '0.0.28' }))
  await ops.install('nav')
  const previous = f.store.find('nav').lastInstall
  server.setCommit(trackingCommit({ version: '0.0.29' }))
  const install = f.manager.installBundle
  f.manager.installBundle = async (spec, options) => {
    const result = await install.call(f.manager, spec, options)
    if (spec === `file:${previous.tarball}`) return result
    return { changed: true, application: 'failed', stage: 'enable',
      error: { code: 'operation-error', diagnostic: 'Host entry failed\ntoken=fake', detail: 'legacy' },
      packageResult: { exitCode: 0, output: 'Progress: resolved 209\nDone' } }
  }
  await assert.rejects(ops.install('nav'), { code: 'install-failed' })
  const [job] = ops.progress().jobs
  assert.match(job.detail, /enable.*operation-error: Host entry failed/)
  assert.match(job.detail, /restored 0\.0\.28/)
  assert.doesNotMatch(job.detail, /fake|Progress|legacy/)
  assert.equal(f.calls.at(-1).spec, `file:${previous.tarball}`)
})

test('prebuilt snapshot installs without executing prepack; missing client never reaches the manager', async t => {
  const { f, ops, server } = await setup(t, trackingCommit({ version: '0.0.25', manifestPatch: prebuilt }))
  await assert.rejects(ops.install('nav'), { code: 'missing-runtime-entry' })
  assert.equal(f.calls.length, 0)
  assert.equal(ops.progress().jobs[0].error, 'missing-runtime-entry')
  server.setCommit(trackingCommit({ version: '0.0.26', manifestPatch: prebuilt, extraFiles: { 'lib/client.js': 'export default {}' } }))
  await ops.install('nav')
  assert.equal(f.store.find('nav').lastInstall.version, '0.0.26')
  assert.deepEqual(ops.progress().jobs, [])
})

test('a stalled branch does not block another install, can be cancelled and retried', { timeout: 10000 }, async t => {
  const entered = Promise.withResolvers()
  const { f, ops } = await setup(t, trackingCommit({ version: '0.0.25' }), url => {
    if (!url.includes('/other/')) return
    entered.resolve()
    return new Promise(() => {}) // transport ignores AbortSignal
  })
  await f.store.add({ id: 'slow', packageName: 'other', source: 'git', url: 'https://github.com/acme/other.git', branch: 'main' })
  const slow = ops.install('slow')
  await entered.promise
  assert.equal(ops.progress().jobs[0].phase, 'downloading')
  await assert.rejects(ops.install('slow'), { code: 'busy' })
  await ops.install('nav')
  assert.equal(f.calls.length, 1)
  assert.equal(ops.cancel('slow').cancelled, true)
  await assert.rejects(slow, { code: 'cancelled' })
  assert.equal(ops.progress().jobs[0].phase, 'cancelled')
  const retry = ops.install('slow')
  assert.equal(ops.cancel('slow').cancelled, true)
  await assert.rejects(retry, { code: 'cancelled' })
  assert.equal(f.calls.length, 1)
})

test('profile writes remain exclusive; a queued operation can be withdrawn safely', { timeout: 10000 }, async t => {
  const { f, ops } = await setup(t, trackingCommit({ version: '0.0.25' }))
  const entered = Promise.withResolvers(), release = Promise.withResolvers()
  const install = f.manager.installBundle.bind(f.manager)
  f.manager.installBundle = async (...args) => { entered.resolve(); await release.promise; return install(...args) }
  await f.store.add({ id: 'local', source: 'tgz', packageName: 'local', path: f.tarball })
  const active = ops.install('nav')
  await entered.promise
  try {
    assert.equal(ops.cancel('nav').cancelled, false)
    const pending = ops.install('local')
    assert.equal(ops.progress().jobs.find(j => j.id === 'local').phase, 'queued')
    ops.cancel('local')
    await assert.rejects(pending, { code: 'cancelled' })
  } finally { release.resolve(); await active }
  assert.equal(f.calls.length, 1)
})

test('changing the source while downloading prevents stale profile writes', { timeout: 10000 }, async t => {
  const entered = Promise.withResolvers(), release = Promise.withResolvers()
  const commit = trackingCommit({ version: '0.0.25' })
  const upstream = githubServer({ commit })
  const { f, ops } = await setup(t, commit, (url, init) => {
    if (!url.includes('/git/ref/')) return
    entered.resolve()
    return release.promise.then(() => upstream.fetch(url, init))
  })
  const pending = ops.install('nav')
  await entered.promise
  try { await ops.setBuildCommand('nav', 'npm run build') } finally { release.resolve() }
  await assert.rejects(pending, { code: 'manifest-mismatch' })
  assert.equal(f.calls.length, 0)
})
