import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { openStore } from '../src/store.js'
import { createOperations } from '../src/operations.js'
import { normalizeRegistry } from '../src/model.js'
import { apply, ROUTE_BASE } from '../index.js'
import { createGithubAuth } from '../src/github-auth.js'
import { githubRepository } from '../src/tracking.js'
import {
  PACKAGE,
  REPOSITORY,
  githubServer,
  itemOf,
  profileDir,
  register,
  serverOperations,
  trackingCommit,
  trackingFixture,
} from './tracking-fixture.js'

test('tracking registration is offline and survives reopening without profile changes', async (t) => {
  const fixture = await trackingFixture(t)
  const profileBefore = await readFile(join(fixture.profile, 'package.json'), 'utf8')
  const lockBefore = await readFile(join(fixture.profile, 'pnpm-lock.yaml'), 'utf8')
  const server = githubServer({ commit: trackingCommit({ version: '0.0.2' }) })
  const operations = serverOperations(fixture, server)

  const registered = await register(fixture, operations)
  assert.equal(server.calls.length, 0, 'registration must not use the network')
  const item = itemOf(registered)
  assert.equal(item.version, '0.0.1')
  assert.equal(item.tracking.repository, REPOSITORY)
  assert.equal(item.tracking.branch, 'main')
  assert.equal(item.tracking.localChanged, false)
  assert.equal(item.tracking.lastCheck.status, 'not-checked')
  assert.equal(item.suggestedRepository, REPOSITORY)
  assert.equal(await readFile(join(fixture.profile, 'package.json'), 'utf8'), profileBefore)
  assert.equal(await readFile(join(fixture.profile, 'pnpm-lock.yaml'), 'utf8'), lockBefore)

  await fixture.store.close()
  const reopened = await openStore({})
  t.after(() => reopened.close())
  const [record] = reopened.tracking()
  assert.equal(record.packageName, PACKAGE)
  assert.equal(record.repository, REPOSITORY)
  assert.equal(record.local.version, '0.0.1')
  const reopenedOperations = createOperations({ get: () => undefined }, reopened, {
    fetchGitHub: async () => { throw new Error('registration reload must not use the network') },
  })
  const listed = await reopenedOperations.trackingList()
  assert.equal(itemOf(listed).tracking.repository, REPOSITORY)
  assert.equal(itemOf(listed).enabled, false)
})

test('tracking checks attach the configured token to api.github.com requests', async (t) => {
  const fixture = await trackingFixture(t)
  const server = githubServer({ commit: trackingCommit({ version: '0.0.2' }) })
  const token = 't'.repeat(40)
  const tokenPath = join(fixture.base, 'github-token')
  await writeFile(tokenPath, `${token}\n`)
  const auth = createGithubAuth({ fetch: server.fetch, tokenPath, env: {} })
  const operations = createOperations(
    { get: (name) => (name === 'pluginManager' ? fixture.manager : undefined) },
    fixture.store,
    { fetchGitHub: auth.fetch, fetchInstaller: auth.fetch, githubAuth: auth.status },
  )

  await register(fixture, operations)
  const checked = itemOf(await operations.trackingCheck(PACKAGE))
  assert.equal(checked.tracking.lastCheck.status, 'update-available', checked.tracking.lastCheck.error)
  assert.ok(server.calls.length >= 2)
  for (const init of server.headers) {
    assert.equal(new Headers(init).get('authorization'), `Bearer ${token}`)
  }
  const snapshot = await operations.trackingList()
  assert.equal(snapshot.githubAuth.authenticated, true)
  assert.equal(snapshot.githubAuth.source, 'file')
  assert.equal(JSON.stringify(snapshot.githubAuth).includes(token), false)
  const registryText = await readFile(join(fixture.home, 'dk-dsh-installer', 'registry.json'), 'utf8')
  assert.equal(registryText.includes(token), false, 'the token must stay out of registry.json')
})

test('tracking records are scoped to the profile and package name', async (t) => {
  const fixture = await trackingFixture(t)
  const operations = serverOperations(fixture, githubServer({ commit: trackingCommit({ version: '0.0.2' }) }))
  await register(fixture, operations)
  const otherProfile = join(fixture.base, 'other-profile')
  await mkdir(otherProfile)
  await writeFile(join(otherProfile, 'package.json'), JSON.stringify({ name: 'other', dependencies: {} }))
  const other = createOperations(
    { get: (name) => (name === 'profileContext' ? { dir: otherProfile } : undefined) },
    fixture.store,
  )
  assert.deepEqual((await other.trackingList()).items, [])
  await assert.rejects(other.trackingCheck(PACKAGE), { code: 'tracking-not-registered' })
  await assert.rejects(
    other.trackingRegister({ packageName: PACKAGE, repository: REPOSITORY }),
    { code: 'tracking-not-installed' },
  )
  assert.equal((await operations.trackingList()).items.length, 1)
})

test('tracking registration only lists installed dk-dsh tgz bundles and excludes the installer', async (t) => {
  const fixture = await trackingFixture(t)
  const profile = JSON.parse(await readFile(join(fixture.profile, 'package.json'), 'utf8'))
  profile.dependencies['other-plugin'] = profile.dependencies[PACKAGE]
  profile.dependencies['dk-dsh-installer'] = profile.dependencies[PACKAGE]
  await writeFile(join(fixture.profile, 'package.json'), JSON.stringify(profile))
  const snapshot = await fixture.operations.trackingList()
  assert.deepEqual(snapshot.items.map((item) => item.packageName), [PACKAGE])
  await assert.rejects(
    fixture.operations.trackingRegister({ packageName: 'other-plugin', repository: REPOSITORY }),
    { code: 'tracking-not-installed' },
  )
})

test('tracking checks distinguish updates, provenance, older versions and failures', async (t) => {
  const fixture = await trackingFixture(t)
  const server = githubServer({ commit: trackingCommit({ version: '0.0.2' }) })
  const operations = serverOperations(fixture, server)
  await register(fixture, operations)

  const update = itemOf(await operations.trackingCheck(PACKAGE))
  assert.equal(update.tracking.lastCheck.status, 'update-available')
  assert.equal(update.tracking.lastCheck.sha, server.currentSha)
  assert.equal(update.tracking.candidate.version, '0.0.2')
  assert.equal(update.tracking.candidate.sha, update.tracking.lastCheck.sha)

  const sameVersion = trackingCommit({ version: '0.0.1' })
  server.setCommit(sameVersion)
  const unverified = itemOf(await operations.trackingCheck(PACKAGE))
  assert.equal(unverified.tracking.lastCheck.status, 'same-version-unverified')
  assert.equal(unverified.tracking.candidate, undefined)

  const record = fixture.store.findTracking(profileDir(fixture), PACKAGE)
  await fixture.store.updateTracking(record.id, {
    lastInstall: {
      at: new Date().toISOString(), sha: sameVersion.sha, version: '0.0.1',
      tarball: fixture.tarball, application: 'applied', saved: true, hostRun: 'test',
    },
  })
  const verified = itemOf(await operations.trackingCheck(PACKAGE))
  assert.equal(verified.tracking.lastCheck.status, 'same-commit')

  server.setCommit(trackingCommit({ version: '0.0.1', marker: 'other commit' }))
  const different = itemOf(await operations.trackingCheck(PACKAGE))
  assert.equal(different.tracking.lastCheck.status, 'same-version-different-commit')
  assert.notEqual(different.tracking.lastCheck.sha, sameVersion.sha)

  server.setCommit(trackingCommit({ version: '0.0.0' }))
  const older = itemOf(await operations.trackingCheck(PACKAGE))
  assert.equal(older.tracking.lastCheck.status, 'upstream-older')
  assert.equal(older.tracking.candidate, undefined)

  server.setCommit(trackingCommit({ version: '0.0.3' }))
  assert.equal(itemOf(await operations.trackingCheck(PACKAGE)).tracking.candidate.version, '0.0.3')
  server.setFailure(404)
  const failed = itemOf(await operations.trackingCheck(PACKAGE))
  assert.equal(failed.tracking.lastCheck.status, 'check-error')
  assert.match(failed.tracking.lastCheck.error, /HTTP 404/)
  assert.equal(failed.tracking.candidate, undefined, 'a failed check must not keep the old candidate')

  server.setFailure(undefined)
  server.setCommit(trackingCommit({ version: '0.0.4', marker: 'branch moved' }))
  const moved = itemOf(await operations.trackingCheck(PACKAGE))
  assert.equal(moved.tracking.lastCheck.status, 'update-available')
  assert.equal(moved.tracking.lastCheck.sha, server.currentSha)
  assert.equal(moved.tracking.candidate.version, '0.0.4')
})

test('changing the registered upstream source clears the old candidate', async (t) => {
  const fixture = await trackingFixture(t)
  const server = githubServer({ commit: trackingCommit({ version: '0.0.2' }) })
  const operations = serverOperations(fixture, server)
  await register(fixture, operations)
  const candidate = itemOf(await operations.trackingCheck(PACKAGE)).tracking.candidate
  assert.ok(candidate)

  const changed = await operations.trackingRegister({
    packageName: PACKAGE, repository: 'other/project', branch: 'release',
  })
  assert.equal(itemOf(changed).tracking.repository, 'other/project')
  assert.equal(itemOf(changed).tracking.branch, 'release')
  assert.equal(itemOf(changed).tracking.lastCheck.status, 'not-checked')
  assert.equal(itemOf(changed).tracking.candidate, undefined)
  assert.equal(fixture.store.findTracking(profileDir(fixture), PACKAGE).candidate, undefined)
  await assert.rejects(operations.trackingInstall(PACKAGE, candidate.sha), { code: 'tracking-check-required' })
  assert.equal(fixture.calls.length, 0)
})

test('a rate-limited GitHub check is neither current nor installable and keeps its reset time', async (t) => {
  const fixture = await trackingFixture(t)
  const server = githubServer({ commit: trackingCommit({ version: '0.0.2' }), rateLimit: true })
  const operations = serverOperations(fixture, server)
  await register(fixture, operations)
  const item = itemOf(await operations.trackingCheck(PACKAGE))
  assert.equal(item.tracking.lastCheck.status, 'rate-limited')
  assert.equal(item.tracking.lastCheck.rateLimitReset, new Date(1700000000 * 1000).toISOString())
  assert.match(item.tracking.lastCheck.error, /rate limit/i)
  assert.equal(item.tracking.candidate, undefined)
  await assert.rejects(operations.trackingInstall(PACKAGE, 'a'.repeat(40)), { code: 'tracking-check-required' })
})

test('a changed local tgz is reported and cannot be installed from a stale candidate', async (t) => {
  const fixture = await trackingFixture(t)
  const server = githubServer({ commit: trackingCommit({ version: '0.0.2' }) })
  const operations = serverOperations(fixture, server)
  await register(fixture, operations)
  const candidate = itemOf(await operations.trackingCheck(PACKAGE)).tracking.candidate
  assert.ok(candidate)

  // Repack the same spec with different content: the saved path is unchanged,
  // but the local archive the user confirmed is no longer the installed source.
  await writeFile(join(fixture.source, 'index.js'), 'export const installed = "changed"\n')
  await writeFile(join(fixture.source, 'package.json'), JSON.stringify({
    name: PACKAGE, version: '0.0.1', private: true, type: 'module', main: 'index.js',
    dsh: { bundle: { patch: './cordis.patch.yml' } },
  }))
  execFileSync('npm', ['pack', '--ignore-scripts', '--pack-destination', join(fixture.tarball, '..')], {
    cwd: fixture.source,
    encoding: 'utf8',
  })
  const checked = itemOf(await operations.trackingCheck(PACKAGE))
  assert.equal(checked.tracking.lastCheck.status, 'local-source-changed')
  assert.equal(checked.tracking.candidate, undefined)
  await assert.rejects(operations.trackingInstall(PACKAGE, candidate.sha), { code: 'tracking-local-changed' })
})

test('normalizeRegistry keeps valid tracking records and scopes duplicates by profile and package', () => {
  const registry = normalizeRegistry({
    tracking: [
      { id: 'a', profileDir: '/p1', packageName: PACKAGE, repository: REPOSITORY, branch: 'main' },
      { id: 'b', profileDir: '/p1', packageName: PACKAGE, repository: REPOSITORY, branch: 'dev' },
      { id: 'c', profileDir: '/p2', packageName: PACKAGE, repository: REPOSITORY },
      { id: 'd', profileDir: '/p3', packageName: PACKAGE, repository: 'not a repository' },
    ],
  })
  assert.equal(registry.tracking.length, 2)
  assert.deepEqual(registry.tracking.map((record) => record.profileDir), ['/p1', '/p2'])
  assert.equal(registry.tracking[0].branch, 'main')
})

test('GitHub repository suggestions accept public forms and reject other hosts', () => {
  for (const value of [
    'acme/dk-dsh-demo',
    'https://github.com/acme/dk-dsh-demo.git',
    'git+https://github.com/acme/dk-dsh-demo',
    'git@github.com:acme/dk-dsh-demo.git',
    'ssh://git@github.com/acme/dk-dsh-demo.git',
    'ssh://git@github.com:22/acme/dk-dsh-demo.git',
    'github:acme/dk-dsh-demo',
    { type: 'git', url: 'https://github.com/acme/dk-dsh-demo' },
  ]) {
    assert.equal(githubRepository(value), REPOSITORY, JSON.stringify(value))
  }
  for (const value of [
    'https://gitlab.com/acme/dk-dsh-demo',
    'https://github.com.example/acme/dk-dsh-demo',
    'not a repository',
    '',
    undefined,
  ]) {
    assert.equal(githubRepository(value), undefined, JSON.stringify(value))
  }
})

test('tracking routes are same-origin JSON and register through the Host boundary', async (t) => {
  const fixture = await trackingFixture(t)
  const routes = {}
  const effects = []
  apply({
    connection: { fetch: { register: (options) => { routes[options.path] = options } } },
    effect: (run) => { effects.push(run()) },
    logger: { warn() {} },
  })
  t.after(() => { for (const dispose of effects) dispose?.() })
  const origin = 'http://localhost:8080'
  const send = (path, body, headers) => routes[`${ROUTE_BASE}/${path}`].fetch(new Request(`${origin}${ROUTE_BASE}/${path}`, {
    method: 'POST', headers, body: JSON.stringify(body),
  }))
  const jsonHeaders = { 'content-type': 'application/json', 'x-dk-dsh-installer': '1' }

  assert.equal((await send('tracking/register', {}, { 'content-type': 'application/json' })).status, 403)
  assert.equal((await send('tracking/register', {}, { ...jsonHeaders, origin: 'https://evil.example' })).status, 403)

  const registered = await send('tracking/register', {
    packageName: PACKAGE, repository: REPOSITORY, branch: 'main',
  }, { ...jsonHeaders, origin })
  assert.equal(registered.status, 200)
  const body = await registered.json()
  assert.equal(body.ok, true)
  assert.equal(itemOf(body).tracking.repository, REPOSITORY)

  const list = await send('tracking/list', {}, { ...jsonHeaders, origin })
  assert.equal(list.status, 200)
  assert.equal(itemOf(await list.json()).tracking.branch, 'main')
})
