import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openStore } from '../src/store.js'
import { createOperations } from '../src/operations.js'
import { apply, ROUTE_BASE } from '../index.js'

function git(repo, ...args) {
  return execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', timeout: 20000 }).trim()
}

// Regression: scanning a GitHub origin previously registered SSH and timed out before authentication.
test('scan suggests HTTPS for standard GitHub SSH remotes only', async (t) => {
  const profile = await mkdtemp(join(tmpdir(), 'dki-scan-'))
  const previousProfile = process.env.DSH_PROFILE_DIR
  process.env.DSH_PROFILE_DIR = profile
  t.after(async () => {
    if (previousProfile === undefined) delete process.env.DSH_PROFILE_DIR
    else process.env.DSH_PROFILE_DIR = previousProfile
    await rm(profile, { recursive: true, force: true })
  })

  const origin = 'git@github.com:demo/Plugin.git'
  const cases = [
    ['checkout', undefined, 'https://github.com/demo/Plugin.git'],
    ['manifest-ssh', 'git+ssh://git@github.com/demo/plugin.git', 'https://github.com/demo/plugin.git'],
    ['ssh-443', 'ssh://git@ssh.github.com:443/demo/plugin.git', 'https://github.com/demo/plugin.git'],
    ['custom-host', 'git@github.com.example:demo/plugin', 'git@github.com.example:demo/plugin'],
    ['custom-port', 'ssh://git@github.com:2222/demo/plugin', 'ssh://git@github.com:2222/demo/plugin'],
    ['https', 'git+https://github.com/demo/Plugin.git', 'https://github.com/demo/Plugin.git'],
    ['blank', '   ', undefined],
    ['no-remote', undefined, undefined],
  ]
  const dependencies = {}
  for (const [name, repository] of cases) {
    await mkdir(join(profile, name))
    await writeFile(join(profile, name, 'package.json'), JSON.stringify({ name, repository }))
    dependencies[name] = `file:${name}`
  }
  const checkout = join(profile, 'checkout')
  git(checkout, 'init', '-q')
  git(checkout, '-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-q', '--allow-empty', '-m', 'init')
  git(checkout, 'remote', 'add', 'origin', origin)
  await writeFile(join(profile, 'package.json'), JSON.stringify({ dependencies }))

  // Stand in for the empty registry; the scan reads real local manifests and git metadata.
  const operations = createOperations({}, { repos: () => [], settings: () => ({ scanRoots: [], gitTimeoutMs: 5000 }) })
  const { suggestions } = await operations.scan()
  for (const [name, , expected] of cases) {
    const suggestion = suggestions.find((item) => item.packageName === name)
    assert.equal(suggestion.url, expected, name)
    assert.equal(suggestion.found, expected !== undefined, name)
  }
  assert.equal(git(checkout, 'config', 'remote.origin.url'), origin)
})

async function createBundle(repo, name, patch = './cordis.patch.yml', files) {
  await mkdir(join(repo, 'modules', 'extra'), { recursive: true })
  await writeFile(join(repo, 'package.json'), JSON.stringify({
    name, version: '0.0.1', private: true, type: 'module', dsh: { bundle: { patch } }, files,
  }, null, 2))
  await writeFile(join(repo, 'modules/extra/cordis.patch.yml'), '[]\n')
  await writeFile(join(repo, 'cordis.patch.yml'), `- insert:\n    - id: ${name}\n      name: '${name}'\n`)
  await writeFile(join(repo, 'index.js'), 'export function apply() {}\n')
  git(repo, 'init', '-q', '-b', 'main')
  git(repo, 'config', 'user.email', 'test@example.com')
  git(repo, 'config', 'user.name', 'Test')
  git(repo, 'add', '.')
  git(repo, 'commit', '-q', '-m', 'initial')
}

async function advanceBundle(repo) {
  await writeFile(join(repo, 'index.js'), 'export const changed = true\n')
  git(repo, 'add', 'index.js')
  git(repo, 'commit', '-q', '-m', 'update without changing the package version')
  return git(repo, 'rev-parse', 'HEAD')
}

async function bundleFixture(t, patch = './cordis.patch.yml', files) {
  const base = await mkdtemp(join(tmpdir(), 'dki-operations-'))
  const home = join(base, 'home')
  const profile = join(home, 'profiles', 'desktop')
  const repo = join(base, 'repo')
  const archive = join(base, 'archive')
  const clones = join(base, 'clones')
  t.after(() => rm(base, { recursive: true, force: true }))

  await mkdir(profile, { recursive: true })
  await writeFile(join(profile, 'package.json'), JSON.stringify({ name: 'desktop', version: '0.0.0', dependencies: {} }, null, 2))
  await createBundle(repo, 'demo-plugin', patch, files)

  const previousHome = process.env.DSH_HOME
  const previousProfile = process.env.DSH_PROFILE_DIR
  const previousName = process.env.DSH_PROFILE
  process.env.DSH_HOME = home
  process.env.DSH_PROFILE_DIR = profile
  process.env.DSH_PROFILE = 'desktop'
  t.after(() => {
    if (previousHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previousHome
    if (previousProfile === undefined) delete process.env.DSH_PROFILE_DIR
    else process.env.DSH_PROFILE_DIR = previousProfile
    if (previousName === undefined) delete process.env.DSH_PROFILE
    else process.env.DSH_PROFILE = previousName
  })

  const store = await openStore({})
  t.after(() => store.close())
  const calls = []
  // Stand in for the profile plugin manager; git clones and npm tarballs are real.
  const manager = {
    async installBundle(spec, options) {
      calls.push({ operation: 'install', spec, options })
      const tarball = spec.slice('file:'.length)
      const manifest = JSON.parse(execFileSync('tar', ['-xOf', tarball, 'package/package.json'], { encoding: 'utf8' }))
      const manifestPath = join(profile, 'package.json')
      const profileManifest = JSON.parse(await readFile(manifestPath, 'utf8'))
      profileManifest.dependencies[manifest.name] = spec
      await writeFile(manifestPath, JSON.stringify(profileManifest, null, 2))
      const moduleDir = join(profile, 'node_modules', manifest.name)
      await mkdir(moduleDir, { recursive: true })
      await writeFile(join(moduleDir, 'package.json'), JSON.stringify(manifest, null, 2))
      return { changed: true, application: 'applied', bundle: manifest.name, version: manifest.version, warnings: [] }
    },
    async removeBundle(name) {
      calls.push({ operation: 'remove', name })
      const manifestPath = join(profile, 'package.json')
      const profileManifest = JSON.parse(await readFile(manifestPath, 'utf8'))
      delete profileManifest.dependencies[name]
      await writeFile(manifestPath, JSON.stringify(profileManifest, null, 2))
      await rm(join(profile, 'node_modules', name), { recursive: true, force: true })
      return { changed: true, application: 'applied', bundle: name, warnings: [] }
    },
  }
  const operations = createOperations({ get: (name) => (name === 'pluginManager' ? manager : undefined) }, store, {
    // The Installer's official GitHub check is independent of these repository fixtures.
    fetchInstaller: async () => new Response(null, { status: 503 }),
  })

  await operations.settings({
    archiveRoot: archive,
    checkoutRoot: clones,
    scanRoots: [base],
    gitTimeoutMs: 20000,
    commandTimeoutMs: 60000,
    defaultBuildCommand: '',
  })

  return { operations, calls, repo, archive, clones, base, profile, manager }
}

// Medium spec: one-click update compares fresh remote commits, not package versions or cached checks.
test('batch update only installs registered, tracked plugins whose remote commit changed', async (t) => {
  const { operations, calls, repo, base } = await bundleFixture(t)
  const pending = join(base, 'pending')
  const current = join(base, 'current')
  await createBundle(pending, 'pending-plugin')
  await createBundle(current, 'current-plugin')
  const changed = await operations.register({ url: repo })
  await operations.register({ url: pending })
  const unchanged = await operations.register({ url: current })
  await operations.install(changed.repo.id)
  await operations.install(unchanged.repo.id)
  const commit = await advanceBundle(repo)
  await advanceBundle(pending)

  const result = await operations.updateAll()
  assert.deepEqual(result.updated.map((item) => item.packageName), ['demo-plugin'])
  assert.deepEqual(result.updated.map((item) => item.source), ['git'])
  assert.deepEqual(result.failed, [])
  assert.equal(result.current, 1)
  assert.deepEqual(result.skipped, [])
  assert.deepEqual(calls.map((call) => call.options.expected.name), ['demo-plugin', 'current-plugin', 'demo-plugin'])
  assert.equal(calls.at(-1).options.enabled, false, 'a batch update must not enable an unselected plugin')
  const [updated, notInstalled, upToDate] = (await operations.list()).repos
  assert.equal(updated.lastInstall.commit, commit)
  assert.equal(updated.lastInstall.version, '0.0.1')
  assert.equal(notInstalled.installed, false)
  assert.equal(upToDate.status, 'current')
})

// Medium spec: a failed check must not use a stale fetched ref or stop other updates.
test('batch update continues after a remote fetch fails', async (t) => {
  const { operations, calls, repo, base, clones } = await bundleFixture(t)
  const healthy = join(base, 'healthy')
  await createBundle(healthy, 'healthy-plugin')
  const broken = await operations.register({ url: repo })
  const working = await operations.register({ url: healthy })
  const previous = await operations.install(broken.repo.id)
  await operations.install(working.repo.id)
  const stale = await advanceBundle(repo)
  const clone = join(clones, 'repo')
  git(clone, 'fetch', 'origin', 'main')
  assert.equal(git(clone, 'rev-parse', 'origin/main'), stale)
  git(repo, 'branch', '-m', 'main', 'unavailable')
  const commit = await advanceBundle(healthy)

  const { updated, failed } = await operations.updateAll()
  assert.deepEqual(failed.map(({ packageName, reason }) => ({ packageName, reason })), [
    { packageName: 'demo-plugin', reason: 'fetch-failed' },
  ])
  assert.deepEqual(updated.map(({ packageName }) => packageName), ['healthy-plugin'])
  assert.deepEqual(calls.slice(2).map((call) => call.options.expected.name), ['healthy-plugin'])
  const { repos } = await operations.list()
  assert.equal(repos[0].lastInstall.commit, previous.install.commit)
  assert.equal(repos[0].status, 'error')
  assert.equal(repos[0].flags.hasUpdate, false, 'the stale ref does not imply an available update')
  assert.equal(repos[1].lastInstall.commit, commit)
})

// Medium spec: the shared registry cannot override a different profile installation source.
test('batch update leaves a plugin alone when its saved spec changed', async (t) => {
  const { operations, calls, repo, profile } = await bundleFixture(t)
  const registered = await operations.register({ url: repo })
  await operations.install(registered.repo.id)
  await advanceBundle(repo)
  await writeFile(join(profile, 'package.json'), JSON.stringify({ dependencies: { 'demo-plugin': '1.0.0' } }))

  const { updated, skipped } = await operations.updateAll()
  assert.deepEqual(updated, [])
  assert.deepEqual(skipped, ['demo-plugin'])
  assert.equal(calls.length, 1)
  assert.equal((await operations.list()).repos[0].batchEligible, false)
})

// Medium regression: a restart result is current only within the host run that got it.
test('a live mount clears the restart warning within the same host run', async (t) => {
  const { operations, repo, manager, profile } = await bundleFixture(t)
  const { repo: registered } = await operations.register({ url: repo })
  const installBundle = manager.installBundle.bind(manager)
  manager.installBundle = async (...args) => ({
    ...await installBundle(...args), application: 'restart-required', restartReason: 'unmanaged-plugin',
  })
  await operations.install(registered.id)
  assert.equal((await operations.list()).repos[0].restartPending, true)

  const records = globalThis[Symbol.for('dk-dsh-installer.activations')]
  const key = `${profile}\u0000demo-plugin`
  records.set(key, { packageName: 'demo-plugin', kind: 'live', handle: { uid: 1, state: 0 } })
  try {
    const [live] = (await operations.list()).repos
    assert.equal(live.restartPending, false)
    assert.equal(live.activation.kind, 'live')
    assert.equal(live.lastInstall.application, 'restart-required', 'the install fact stays honest')

    records.set(key, { packageName: 'demo-plugin', kind: 'live', handle: { uid: null, state: 0 } })
    assert.equal((await operations.list()).repos[0].restartPending, true, 'a dead mount needs the restart again')
  } finally {
    records.delete(key)
  }
})

test('restart warning clears in a new host process without losing install history', async (t) => {
  const { operations, repo, manager, profile, clones } = await bundleFixture(t)
  const { repo: registered } = await operations.register({ url: repo })
  const installBundle = manager.installBundle.bind(manager)
  manager.installBundle = async (...args) => ({
    ...await installBundle(...args), application: 'restart-required', restartReason: 'unmanaged-plugin',
  })

  const installed = await operations.install(registered.id)
  assert.equal(installed.repo.restartPending, true)
  // The activation attempt does not change the restart answer; it records why,
  // which is what the page shows instead of a bare warning.
  assert.equal(installed.repo.lastInstall.activation.kind, 'failed')
  assert.equal(installed.repo.lastInstall.activation.reason, 'patch-unreadable')
  assert.equal((await operations.list()).repos[0].restartPending, true)
  const restarted = execFileSync(process.execPath, ['--input-type=module', '-e', `
    import { openStore } from ${JSON.stringify(new URL('../src/store.js', import.meta.url).href)}
    import { createOperations } from ${JSON.stringify(new URL('../src/operations.js', import.meta.url).href)}
    const result = await createOperations({}, await openStore()).list()
    process.stdout.write(JSON.stringify(result.repos[0]))
  `], { encoding: 'utf8', timeout: 20000 })
  const current = JSON.parse(restarted)
  assert.equal(current.restartPending, false)
  assert.equal(current.lastInstall.application, 'restart-required')
  assert.equal(current.lastInstall.restartReason, 'unmanaged-plugin')

  git(join(clones, 'repo'), 'update-ref', '-d', 'refs/remotes/origin/main')
  const [withoutRemoteRef] = (await operations.list()).repos
  assert.equal(withoutRemoteRef.status, 'update-unknown')
  assert.equal(withoutRemoteRef.restartPending, true, 'restart does not depend on the remote check')
  assert.equal((await operations.checkAll()).repos[0].status, 'current')

  await writeFile(join(profile, 'package.json'), JSON.stringify({ dependencies: { 'demo-plugin': '1.0.0' } }))
  const [untracked] = (await operations.list()).repos
  assert.equal(untracked.restartPending, false)
  assert.equal(untracked.status, 'update-unknown')
  assert.equal(untracked.flags.hasUpdate, false)
})

test('failed remote check survives reloading the repository list', async (t) => {
  const { operations, repo } = await bundleFixture(t)
  const { repo: registered } = await operations.register({ url: repo })
  await operations.install(registered.id)
  git(repo, 'branch', '-m', 'main', 'unavailable')

  const [checked] = (await operations.checkAll()).repos
  assert.equal(checked.status, 'error')
  const [listed] = (await operations.list()).repos
  assert.equal(listed.status, 'error')
  assert.ok(listed.lastCheck.error)
  assert.equal(listed.flags.canInstall, true, 'the user can retry manually')

  git(repo, 'branch', '-m', 'unavailable', 'main')
  const [recovered] = (await operations.checkAll()).repos
  assert.equal(recovered.status, 'current')
  assert.equal(recovered.lastCheck.error, undefined)
})

// Medium spec: one check covers every entry in registry order, and one
// unreachable remote must not hide the other results.
test('a repository check covers every entry and isolates a failed fetch', async (t) => {
  const { operations, repo, base } = await bundleFixture(t)
  const healthy = join(base, 'healthy')
  await createBundle(healthy, 'healthy-plugin')
  await operations.register({ url: repo })
  await operations.register({ url: healthy })
  git(repo, 'branch', '-m', 'main', 'unavailable')

  const { repos } = await operations.checkAll()
  assert.deepEqual(repos.map((item) => item.packageName), ['demo-plugin', 'healthy-plugin'])
  assert.equal(repos[0].status, 'error')
  assert.ok(repos[0].lastCheck.error)
  assert.equal(repos[1].status, 'not-installed')
  assert.equal(repos[1].lastCheck.error, undefined)
  for (const item of repos) assert.ok(!Number.isNaN(Date.parse(item.lastCheck.at)))

  const listed = (await operations.list()).repos
  assert.deepEqual(listed.map((item) => item.packageName), ['demo-plugin', 'healthy-plugin'])
  assert.ok(listed[0].lastCheck.error)
  assert.equal(listed[1].lastCheck.error, undefined)
})

// Medium spec: another request cannot mutate the profile or cache while a batch owns it.
test('batch update rejects overlapping installer mutations', async (t) => {
  const { operations, repo, manager } = await bundleFixture(t)
  const registered = await operations.register({ url: repo })
  await operations.install(registered.repo.id)
  await advanceBundle(repo)
  const entered = Promise.withResolvers()
  const release = Promise.withResolvers()
  const installBundle = manager.installBundle.bind(manager)
  manager.installBundle = async (...args) => {
    entered.resolve()
    await release.promise
    return installBundle(...args)
  }
  const batch = operations.updateAll()
  try {
    await Promise.race([entered.promise, batch])
    await assert.rejects(operations.install(registered.repo.id), { code: 'busy' })
    await assert.rejects(operations.checkAll(), { code: 'busy' })
    await assert.rejects(operations.updateAll(), { code: 'busy' })
  } finally {
    release.resolve()
    await batch
  }
  assert.equal((await batch).updated.length, 1)
  assert.equal((await operations.updateAll()).current, 1)
})

// Medium spec: the profile mutation is available only through the guarded JSON API.
test('batch update route requires a same-origin JSON request', async (t) => {
  await bundleFixture(t)
  const effects = []
  let route
  apply({
    connection: { fetch: { register: (options) => {
      if (options.path === `${ROUTE_BASE}/update-all`) route = options
    } } },
    effect: (run) => { effects.push(run()) },
  })
  t.after(() => { for (const dispose of effects) dispose?.() })
  const origin = 'http://localhost:8080'
  const send = (headers) => route.fetch(new Request(`${origin}${route.path}`, { method: 'POST', headers, body: '{}' }))
  assert.deepEqual(route.methods, ['POST'])
  assert.equal((await send({ 'content-type': 'application/json' })).status, 403)
  const headers = { 'content-type': 'application/json', 'x-dk-dsh-installer': '1' }
  assert.equal((await send({ ...headers, origin: 'https://other.example' })).status, 403)
  const response = await send({ ...headers, origin })
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { ok: true, updated: [], failed: [], skipped: [], current: 0 })
})

// Medium regression: Helm declares multiple package-relative patch files.
const multiPatch = ['./cordis.patch.yml', './modules/extra/cordis.patch.yml']
test('registers a bundle with multiple patch files', async (t) => {
  const { operations, repo } = await bundleFixture(t, multiPatch)
  const registered = await operations.register({ url: repo })
  assert.equal(registered.repo.status, 'not-installed')
})

test('installs a packed bundle with multiple patch files', async (t) => {
  const { operations, repo } = await bundleFixture(t, multiPatch)
  const registered = await operations.register({ url: repo })
  const installed = await operations.install(registered.repo.id)
  assert.equal(installed.repo.status, 'current')
})

// Medium spec: finding another patch with the same filename cannot satisfy a missing entry.
test('refuses installation when the tarball omits the second declared patch', async (t) => {
  const { operations, repo, calls } = await bundleFixture(t, [...multiPatch].reverse(), ['modules'])
  const registered = await operations.register({ url: repo })
  await assert.rejects(operations.install(registered.repo.id), (error) =>
    error.code === 'not-bundle' && error.detail === 'the tarball does not include cordis.patch.yml')
  assert.equal(calls.length, 0)
})

// Medium spec: all array entries have the same validation requirements as a single patch.
for (const [label, patch, detail] of [
  ['an empty list', [], 'dsh.bundle.patch'],
  ['a blank path', [multiPatch[0], ' '], 'dsh.bundle.patch'],
  ['a non-string path', [multiPatch[0], null], 'dsh.bundle.patch'],
  ['a missing file', [multiPatch[0], './missing.yml'], 'missing.yml'],
  ['a directory', [multiPatch[0], './modules'], 'modules'],
  ['a path outside the package', [multiPatch[0], '../outside.yml'], 'relative to the package'],
]) {
  test(`refuses to register a patch declaration with ${label}`, async (t) => {
    const { operations, repo } = await bundleFixture(t, patch)
    await assert.rejects(operations.register({ url: repo }), (error) =>
      error.code === 'not-bundle' && error.detail.includes(detail))
    assert.deepEqual((await operations.list()).repos, [])
  })
}

test('settings reject unsafe CA, proxy, skip-verification and installer sources', async (t) => {
  const { operations, archive, clones, base } = await bundleFixture(t)
  const valid = {
    archiveRoot: archive,
    checkoutRoot: clones,
    scanRoots: [base],
    gitTimeoutMs: 20000,
    commandTimeoutMs: 60000,
  }
  const saved = await operations.settings({
    ...valid,
    gitCaFile: '/tmp/network-ca.pem',
    httpsProxy: 'socks5://127.0.0.1:1080',
    skipTlsVerify: false,
    installerTarball: 'https://example.com/dk-dsh-installer-1.0.0.tgz',
  })
  assert.equal(saved.settings.gitCaFile, '/tmp/network-ca.pem')
  assert.equal(saved.settings.httpsProxy, 'socks5://127.0.0.1:1080')
  assert.equal(saved.settings.skipTlsVerify, false)
  assert.equal(saved.settings.installerTarball, 'https://example.com/dk-dsh-installer-1.0.0.tgz')

  const reject = async (patch, pattern) => {
    await assert.rejects(operations.settings({ ...valid, ...patch }), (error) =>
      error.code === 'invalid-settings' && pattern.test(error.detail))
  }
  await reject({ gitCaFile: 'relative/network-ca.pem' }, /gitCaFile must be an absolute path/)
  await reject({ httpsProxy: 'ftp://127.0.0.1:21' }, /http, https, socks4 or socks5/)
  await reject({ httpsProxy: 'not a url' }, /httpsProxy must be a valid URL/)
  await reject({ skipTlsVerify: 'yes' }, /skipTlsVerify must be a boolean/)
  await reject({ installerTarball: 'https://example.com/dk-dsh-installer.zip' }, /must point to a \.tgz/)
  await reject({ installerTarball: 'relative/dk-dsh-installer.tgz' }, /http\(s\) URL or an absolute \.tgz path/)
  await reject({ installerTarball: '/tmp/dk-dsh-installer.tar.gz' }, /must be a \.tgz file/)
})

test('installs only the remote branch and reports updates', async (t) => {
  const { operations, calls, repo, archive, clones, base } = await bundleFixture(t)
  await assert.rejects(operations.settings({
    archiveRoot: archive,
    checkoutRoot: clones,
    scanRoots: [base],
    gitTimeoutMs: 20000,
    commandTimeoutMs: 60000,
    autoCheckMinutes: 12.5,
  }), (error) => error?.code === 'invalid-settings' && /autoCheckMinutes/.test(error?.detail ?? ''))

  await assert.rejects(operations.register({}), (error) => error?.code === 'invalid-request')

  const registered = await operations.register({ url: repo })
  assert.equal(registered.repo.packageName, 'demo-plugin')
  assert.equal(registered.repo.status, 'not-installed')
  assert.equal(registered.repo.url, repo)
  assert.equal(registered.repo.branch, 'main')
  assert.ok(registered.repo.dir.startsWith(clones))
  await assert.rejects(operations.register({ url: repo }), (error) => error?.code === 'duplicate')

  // An uncommitted edit in the source repository must never reach the tarball.
  await writeFile(join(repo, 'index.js'), 'export const localOnly = true\n')

  const installed = await operations.install(registered.repo.id)
  assert.equal(calls[0].operation, 'install')
  assert.match(calls[0].spec, /^file:.*demo-plugin-0\.0\.1\.tgz$/)
  assert.deepEqual(calls[0].options.expected, { name: 'demo-plugin', version: '0.0.1' })
  assert.equal(installed.repo.status, 'current')
  assert.equal(installed.install.version, '0.0.1')
  assert.equal(installed.install.application, 'applied')
  assert.equal(installed.install.commit, git(repo, 'rev-parse', 'HEAD'))
  assert.ok(installed.install.tarball.startsWith(archive))
  const packedSource = execFileSync('tar', ['-xOf', installed.install.tarball, 'package/index.js'], { encoding: 'utf8' })
  assert.equal(packedSource.trim(), 'export function apply() {}')

  await writeFile(join(repo, 'package.json'), JSON.stringify({
    name: 'demo-plugin',
    version: '0.0.2',
    private: true,
    type: 'module',
    dsh: { bundle: { patch: './cordis.patch.yml' } },
  }, null, 2))
  git(repo, 'add', 'package.json')
  git(repo, 'commit', '-q', '-m', 'bump')

  const checked = await operations.checkAll()
  assert.equal((await operations.list()).installer.status, 'unchecked')
  assert.equal(checked.repos[0].status, 'update-available')
  assert.equal(checked.repos[0].flags.hasUpdate, true)
  assert.equal(checked.repos[0].lastCheck.hasUpdate, true)

  const reinstalled = await operations.install(registered.repo.id)
  assert.equal(reinstalled.install.version, '0.0.2')
  assert.equal(reinstalled.repo.status, 'current')

  const listed = await operations.list()
  assert.equal(listed.repos[0].installed, true)
  assert.equal(listed.repos[0].status, 'current')
  assert.equal(listed.settings.autoCheckMinutes, 10)

  const uninstalled = await operations.uninstall(registered.repo.id)
  assert.equal(calls[2].operation, 'remove')
  assert.equal(uninstalled.stillInstalled, false)
  assert.equal(uninstalled.repo.installed, false)
  assert.equal(uninstalled.repo.status, 'not-installed')
})
