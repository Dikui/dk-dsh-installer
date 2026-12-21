import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readdir } from 'node:fs/promises'
import { trackingFixture, trackingCommit, githubServer, serverOperations, REPOSITORY } from './tracking-fixture.js'

// GitHub is always simulated in these tests, including Git-first retries.
test.beforeEach(t => {
  const env = process.env
  process.env = { ...env, GIT_ALLOW_PROTOCOL: 'file', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' }
  t.after(() => { process.env = env })
})

test('saving returns failed branch IDs without waiting for GitHub; a separate check refreshes them', async t => {
  const fixture = await trackingFixture(t)
  const { store } = fixture
  const server = githubServer({ commit: trackingCommit({ version: '0.0.2' }) })
  const ops = serverOperations(fixture, server)
  const lastCheck = { at: new Date().toISOString(), error: 'Command failed: git fetch --quiet --prune origin' }
  await store.add({ id: 'failed', packageName: 'dk-dsh-demo', source: 'git',
    url: `https://github.com/${REPOSITORY}.git`, branch: 'main', lastCheck })
  const saved = await ops.settings({ ...store.settings(), githubMode: 'api' })
  assert.deepEqual(saved.recheckIds, ['failed'])
  assert.equal(store.settings().githubMode, 'api')
  assert.equal(server.calls.length, 0)
  await ops.checkAll(saved.recheckIds)
  const [repo] = (await ops.list()).repos
  assert.equal(repo.lastCheck.error, undefined)
  assert.equal(repo.remoteCommit, server.currentSha)
  await store.update('failed', { lastCheck })
  await ops.settings(store.settings())
  assert.deepEqual(store.find('failed').lastCheck, lastCheck)
  await ops.settings({ ...store.settings(), githubMode: 'git' })
  server.setRateLimit(true)
  const retry = await ops.settings({ ...store.settings(), githubMode: 'api' })
  await ops.checkAll(retry.recheckIds)
  assert.match(store.find('failed').lastCheck.error, /rate limit/i)
})

test('machine API mode checks and installs remote branches without a clone', async t => {
  const fixture = await trackingFixture(t)
  const { store } = fixture
  const server = githubServer({ commit: trackingCommit({ version: '0.0.2' }) })
  const ops = serverOperations(fixture, server)
  assert.equal(store.settings().githubMode, 'git')
  await ops.settings({ ...store.settings(), githubMode: 'api' })
  await ops.register({ source: 'git', url: `https://github.com/${REPOSITORY}.git` })
  const { id } = store.repos()[0]
  await ops.install(id)
  assert.equal(store.find(id).lastInstall.commit, server.currentSha)
  assert.equal((await ops.updateAll()).current, 1)
  server.setCommit(trackingCommit({ version: '0.0.3' }))
  await ops.checkAll()
  assert.equal(store.find(id).lastCheck.hasUpdate, true)
  assert.equal((await ops.updateAll()).updated.length, 1)
  assert.equal(store.find(id).lastInstall.version, '0.0.3')
  await ops.install(id)
  server.setRateLimit(true)
  await ops.checkAll()
  assert.ok(store.find(id).lastCheck.error)
  server.setRateLimit(false)
  await ops.settings({ ...store.settings(), githubMode: 'auto' })
  await ops.checkAll() // HTTPS disabled above: only the simulated API can succeed
  assert.equal(store.find(id).lastCheck.apiCommit, server.currentSha)
  assert.equal(store.find(id).lastCheck.error, undefined)
})

test('switching from API to Git compares the same branch SHA without a clone or registration', async t => {
  const fixture = await trackingFixture(t)
  const { store, source } = fixture
  const git = (...args) => execFileSync('git', ['-C', source, ...args], { encoding: 'utf8' }).trim()
  git('init', '-q', '-b', 'main')
  git('add', '.')
  git('-c', 'user.name=test', '-c', 'user.email=test@users.noreply.github.com', 'commit', '-qm', 'first')
  const url = `https://github.com/${REPOSITORY}.git`
  Object.assign(process.env, { GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: `url.${source}.insteadOf`, GIT_CONFIG_VALUE_0: url })
  const server = githubServer({ commit: { ...trackingCommit({ version: '0.0.2' }), sha: git('rev-parse', 'HEAD') } })
  const ops = serverOperations(fixture, server)
  await ops.settings({ ...store.settings(), githubMode: 'api' })
  await ops.register({ source: 'git', url })
  const { id } = store.repos()[0]
  await ops.install(id)
  server.setRateLimit(true)
  const saved = await ops.settings({ ...store.settings(), githubMode: 'git' })
  await ops.checkAll(saved.recheckIds)
  assert.equal((await ops.list()).repos[0].status, 'current')
  assert.equal(store.find(id).lastCheck.gitCommit, server.currentSha)
  git('-c', 'user.name=test', '-c', 'user.email=test@users.noreply.github.com', 'commit', '--allow-empty', '-qm', 'next')
  assert.equal((await ops.checkAll()).repos[0].updateAvailable, true)
  assert.deepEqual(await readdir(store.settings().checkoutRoot), [])
})

test('API and fallback refuse to skip a required build', async t => {
  const fixture = await trackingFixture(t)
  const { store } = fixture
  const server = githubServer({ commit: trackingCommit({ version: '0.0.2' }) })
  const ops = serverOperations(fixture, server)
  await ops.settings({ ...store.settings(), githubMode: 'api' })
  await ops.register({ source: 'git', url: `https://github.com/${REPOSITORY}.git`, buildCommand: 'npm run build' })
  const { id } = store.repos()[0]
  await assert.rejects(ops.install(id), { code: 'api-build-required' })
  await ops.setBuildCommand(id, '')
  await ops.settings({ ...store.settings(), githubMode: 'auto', defaultBuildCommand: 'npm run build' })
  await assert.rejects(ops.install(id), { code: 'api-build-required' })
  await ops.settings({ ...store.settings(), defaultBuildCommand: '' })
  server.setCommit(trackingCommit({ version: '0.0.3', manifestPatch: { scripts: { prepare: 'npm run build' } } }))
  await assert.rejects(ops.install(id), { code: 'api-build-required' })
  assert.equal(fixture.calls.length, 0)
})

test('API snapshot recovers a timed-out blob without downloading successful blobs again', async t => {
  const fixture = await trackingFixture(t)
  const server = githubServer({ commit: trackingCommit({ version: '0.0.2', manifestPatch: { scripts: { build: 'exit 1' } } }) })
  const blobs = []
  const ops = serverOperations(fixture, { fetch: async (url, init) => {
    if (url.includes('/git/blobs/')) {
      blobs.push(url)
      if (blobs.length === 1) throw new DOMException('timeout', 'TimeoutError')
    }
    return server.fetch(url, init)
  } })
  await ops.settings({ ...fixture.store.settings(), githubMode: 'api' })
  await ops.register({ source: 'git', url: `https://github.com/${REPOSITORY}.git` })
  await ops.install(fixture.store.repos()[0].id)
  assert.equal(blobs.at(-1), blobs[0])
  assert.equal(blobs.length, new Set(blobs).size + 1)
  assert.equal(fixture.calls.length, 1)
})
