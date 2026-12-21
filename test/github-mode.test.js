import test from 'node:test'
import assert from 'node:assert/strict'
import { trackingFixture, trackingCommit, githubServer, serverOperations, REPOSITORY } from './tracking-fixture.js'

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
  await ops.checkAll() // no local clone, so Git fails before any network request
  assert.equal(store.find(id).lastCheck.apiCommit, server.currentSha)
  assert.equal(store.find(id).lastCheck.error, undefined)
})
