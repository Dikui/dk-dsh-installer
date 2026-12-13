import test from 'node:test'
import assert from 'node:assert/strict'
import { access, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  PACKAGE,
  REPOSITORY,
  githubServer,
  itemOf,
  profileDir,
  register,
  serverOperations,
  tarballManifest,
  tarballText,
  trackingCommit,
  trackingFixture,
} from './tracking-fixture.js'

test('tracking installs the confirmed commit from api.github.com and preserves a disabled package', async (t) => {
  const fixture = await trackingFixture(t)
  const commit = trackingCommit({
    version: '0.0.2',
    extraFiles: {
      'prepack.js': "require('node:fs').writeFileSync(process.env.DK_TRACKING_SCRIPT_MARKER, 'ran')\n",
    },
    manifestPatch: {
      scripts: {
        prepack: 'node prepack.js',
        postinstall: 'node prepack.js',
      },
    },
  })
  const server = githubServer({ commit })
  const operations = serverOperations(fixture, server)
  await register(fixture, operations)
  const checked = itemOf(await operations.trackingCheck(PACKAGE))
  const sha = checked.tracking.candidate.sha

  const beforeInstall = server.calls.length
  const result = await operations.trackingInstall(PACKAGE, sha)
  const installCalls = server.calls.slice(beforeInstall)
  const installedItem = itemOf(result)
  assert.equal(result.saved, true)
  assert.equal(result.effective, 'applied')
  assert.equal(result.application, 'applied')
  assert.equal(installCalls.some((url) => url.includes('/git/ref/')), false, 'install must not resolve the branch again')
  assert.equal(installCalls.some((url) => /raw\.githubusercontent|\/contents\/|codeload/.test(url)), false,
    'install must only use the tree/blob API')
  for (const url of installCalls) assert.match(url, /^https:\/\/api\.github\.com\//)
  assert.deepEqual(fixture.calls.map((call) => call.options.enabled), [false])
  assert.equal(fixture.calls[0].options.expected.version, '0.0.2')

  const profile = JSON.parse(await readFile(join(fixture.profile, 'package.json'), 'utf8'))
  assert.match(profile.dependencies[PACKAGE], /^file:.*dk-dsh-demo-0\.0\.2\.tgz$/)
  assert.ok(profile.dependencies[PACKAGE].endsWith(`${installedItem.tracking.lastInstall.tarball}`))
  assert.deepEqual(profile.dsh.profile.bundles, [], 'a disabled package must stay disabled')
  assert.equal(tarballManifest(profile.dependencies[PACKAGE].slice(5)).version, '0.0.2')
  const lock = await readFile(join(fixture.profile, 'pnpm-lock.yaml'), 'utf8')
  assert.match(lock, /version: 'file:.*dk-dsh-demo-0\.0\.2\.tgz'/)
  const installed = JSON.parse(await readFile(join(fixture.profile, 'node_modules', PACKAGE, 'package.json'), 'utf8'))
  assert.equal(installed.version, '0.0.2')

  const tarball = installedItem.tracking.lastInstall.tarball
  assert.equal(tarballManifest(tarball).version, '0.0.2')
  assert.match(tarballText(tarball, 'package/index.js'), /0\.0\.2/)
  assert.match(tarballText(tarball, 'package/cordis.patch.yml'), /dk-dsh-demo/)
  await assert.rejects(access(process.env.DK_TRACKING_SCRIPT_MARKER), { code: 'ENOENT' },
    'an upstream lifecycle script must never execute during tracking pack')

  const record = fixture.store.findTracking(profileDir(fixture), PACKAGE)
  assert.equal(record.candidate, undefined)
  assert.equal(record.lastCheck.status, 'same-commit')
  assert.equal(record.lastInstall.sha, sha)
  assert.equal(installedItem.tracking.lastInstall.sha, sha)
  assert.equal(installedItem.tracking.restartPending, false)
})

test('tracking install preserves an enabled package and reports a restart as pending, not applied', async (t) => {
  const fixture = await trackingFixture(t, { enabled: true })
  const server = githubServer({ commit: trackingCommit({ version: '0.0.2' }) })
  const operations = serverOperations(fixture, server)
  await register(fixture, operations)
  const candidate = itemOf(await operations.trackingCheck(PACKAGE)).tracking.candidate
  fixture.manager.application = 'restart-required'
  const result = await operations.trackingInstall(PACKAGE, candidate.sha)
  assert.equal(result.saved, true)
  assert.equal(result.effective, 'restart-required')
  assert.equal(result.application, 'restart-required')
  assert.deepEqual(fixture.calls.map((call) => call.options.enabled), [true])
  const profile = JSON.parse(await readFile(join(fixture.profile, 'package.json'), 'utf8'))
  assert.deepEqual(profile.dsh.profile.bundles, [PACKAGE])
  assert.equal(itemOf(result).tracking.restartPending, true)
  const listed = itemOf(await operations.trackingList())
  assert.equal(listed.tracking.lastInstall.application, 'restart-required')
  assert.equal(listed.tracking.restartPending, true, 'the page must not report a hot-applied restart')
})

test('a package saved but not enabled reports saved and failed separately', async (t) => {
  const fixture = await trackingFixture(t)
  const server = githubServer({ commit: trackingCommit({ version: '0.0.2' }) })
  const operations = serverOperations(fixture, server)
  await register(fixture, operations)
  const candidate = itemOf(await operations.trackingCheck(PACKAGE)).tracking.candidate
  fixture.manager.rejectAfterSave = true
  const result = await operations.trackingInstall(PACKAGE, candidate.sha)
  assert.equal(result.saved, true)
  assert.equal(result.effective, 'failed')
  assert.match(result.detail, /could not be enabled/)
  const record = fixture.store.findTracking(profileDir(fixture), PACKAGE)
  assert.equal(record.lastInstall.application, 'failed')
  assert.equal(record.lastInstall.saved, true)
  assert.equal(record.candidate, undefined)
})

test('an interrupted blob download keeps the candidate and reuses verified blobs on retry', async (t) => {
  const fixture = await trackingFixture(t)
  const commit = trackingCommit({
    version: '0.0.2',
    extraFiles: { 'lib/extra.js': 'export const extra = true\n' },
  })
  const extraSha = commit.entries.find((entry) => entry.path === 'lib/extra.js').sha
  const server = githubServer({ commit, failBlobsOnce: [extraSha] })
  const operations = serverOperations(fixture, server)
  await register(fixture, operations)
  const candidate = itemOf(await operations.trackingCheck(PACKAGE)).tracking.candidate

  await assert.rejects(operations.trackingInstall(PACKAGE, candidate.sha), (error) => {
    assert.equal(error.code, 'tracking-http')
    assert.match(error.detail, /HTTP 500/)
    return true
  })
  const afterFailure = fixture.store.findTracking(profileDir(fixture), PACKAGE)
  assert.equal(afterFailure.candidate.sha, candidate.sha, 'a transient download failure must keep the confirmed candidate')

  const firstAttemptBlobs = server.calls.filter((url) => url.includes('/git/blobs/'))
  assert.ok(firstAttemptBlobs.some((url) => url.endsWith(extraSha)))
  const callsBeforeRetry = server.calls.length
  const result = await operations.trackingInstall(PACKAGE, candidate.sha)
  assert.equal(result.saved, true)
  const retryCalls = server.calls.slice(callsBeforeRetry)
  assert.deepEqual(retryCalls.filter((url) => url.includes('/git/blobs/')), [
    `https://api.github.com/repos/${REPOSITORY}/git/blobs/${extraSha}`,
  ], 'only the missing blob is downloaded again')
  assert.equal(retryCalls.some((url) => url.includes('/git/ref/')), false)
})

test('tracking refuses a mismatched SHA, a changed local dependency and an invalid entry', async (t) => {
  const fixture = await trackingFixture(t)
  const server = githubServer({ commit: trackingCommit({ version: '0.0.2' }) })
  const operations = serverOperations(fixture, server)
  await register(fixture, operations)
  const candidate = itemOf(await operations.trackingCheck(PACKAGE)).tracking.candidate

  await assert.rejects(operations.trackingInstall(PACKAGE, 'b'.repeat(40)), { code: 'tracking-check-required' })
  assert.equal(fixture.calls.length, 0)

  const profilePath = join(fixture.profile, 'package.json')
  const profile = JSON.parse(await readFile(profilePath, 'utf8'))
  profile.dependencies[PACKAGE] = 'file:/tmp/somewhere-else.tgz'
  await writeFile(profilePath, JSON.stringify(profile))
  await assert.rejects(operations.trackingInstall(PACKAGE, candidate.sha), { code: 'tracking-not-installed' })
  assert.equal(fixture.calls.length, 0)
  assert.equal(fixture.store.findTracking(profileDir(fixture), PACKAGE).candidate, undefined)

  // Restore the dependency, re-check, then install a commit without its declared entry.
  profile.dependencies[PACKAGE] = `file:${fixture.tarball}`
  await writeFile(profilePath, JSON.stringify(profile))
  await register(fixture, operations)
  const broken = trackingCommit({
    version: '0.0.3',
    manifestPatch: { main: 'missing.js', exports: undefined },
    extraFiles: {},
  })
  broken.entries = broken.entries.filter((entry) => entry.path !== 'index.js')
  server.setCommit(broken)
  const brokenCandidate = itemOf(await operations.trackingCheck(PACKAGE)).tracking.candidate
  await assert.rejects(operations.trackingInstall(PACKAGE, brokenCandidate.sha), { code: 'tracking-entry-missing' })
  assert.equal(fixture.calls.length, 0)
})

test('tracking install queues other installer operations', async (t) => {
  const fixture = await trackingFixture(t)
  const server = githubServer({ commit: trackingCommit({ version: '0.0.2' }) })
  const operations = serverOperations(fixture, server)
  await register(fixture, operations)
  const candidate = itemOf(await operations.trackingCheck(PACKAGE)).tracking.candidate
  const original = fixture.manager.installBundle.bind(fixture.manager)
  const entered = Promise.withResolvers()
  const release = Promise.withResolvers()
  fixture.manager.installBundle = async (...args) => {
    entered.resolve()
    await release.promise
    return original(...args)
  }
  const install = operations.trackingInstall(PACKAGE, candidate.sha)
  await Promise.race([entered.promise, install])
  const settled = []
  const track = (name, promise) => {
    promise.then((value) => settled.push([name, 'ok', value]), (error) => settled.push([name, 'error', error]))
    return promise
  }
  const check = track('check', operations.trackingCheck(PACKAGE))
  const updateAll = track('update-all', operations.updateAll())
  await new Promise((resolve) => setTimeout(resolve, 50))
  assert.deepEqual(settled, [], 'queued requests wait for the tracking install')
  release.resolve()
  const result = await install
  assert.equal(result.saved, true)
  assert.equal(itemOf(await check).packageName, PACKAGE)
  assert.equal((await updateAll).current, 0)
})
