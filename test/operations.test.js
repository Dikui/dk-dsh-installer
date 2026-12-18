import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { lstat, mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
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

  return { operations, calls, repo, archive, clones, base, profile, manager, store }
}

// Reproduce pnpm 11.28.5's split state: the declaration is a tarball, but the
// root importer and the on-disk module still point at the development tree.
async function linkDevelopment({ profile, repo }, spec, name = 'demo-plugin') {
  const moduleDir = join(profile, 'node_modules', name)
  await mkdir(join(moduleDir, '..'), { recursive: true })
  await rm(moduleDir, { recursive: true, force: true })
  await symlink(repo, moduleDir, 'junction')
  await writeFile(join(profile, 'package.json'), JSON.stringify({ dependencies: { [name]: spec } }))
  await writeFile(join(profile, 'pnpm-lock.yaml'), `lockfileVersion: '9.0'\n\nimporters:\n\n  .:\n    dependencies:\n      '${name}':\n        specifier: '${spec}'\n        version: link:${relative(profile, repo)}\n`)
}

// Medium regression: a same-version checkout is not a verified tarball installation.
test('a file declaration with a linked resolution requires explicit confirmation', async (t) => {
  const fixture = await bundleFixture(t)
  const { operations, calls, repo, profile } = fixture
  const { repo: registered } = await operations.register({ url: repo })
  const { install } = await operations.install(registered.id)
  await linkDevelopment(fixture, `file:${install.tarball}`)

  const [linked] = (await operations.list()).repos
  assert.equal(linked.developmentLink, await realpath(repo))
  assert.equal(linked.installedVersion, undefined)
  assert.equal(linked.batchEligible, false)
  await assert.rejects(operations.install(registered.id), { code: 'development-link-confirmation' })
  await assert.rejects(operations.install(registered.id, '/stale/target'), { code: 'development-link-confirmation' })
  await advanceBundle(repo)
  const batch = await operations.updateAll()
  assert.deepEqual(batch.skippedDevelopmentLinks, ['demo-plugin'])
  assert.deepEqual(batch.updated, [])
  assert.equal(calls.length, 1, 'listing, an unconfirmed install, and the batch must not touch the profile')
  assert.equal(await realpath(join(profile, 'node_modules/demo-plugin')), await realpath(repo))
})

async function registeredLink(t) {
  const fixture = await bundleFixture(t)
  const { operations, repo } = fixture
  const { repo: registered } = await operations.register({ url: repo })
  await linkDevelopment(fixture, `link:${relative(fixture.profile, repo)}`)
  return { ...fixture, id: registered.id, target: await realpath(repo) }
}

async function removeFixtureLock(fixture, ...args) {
  const result = await fixture.removeBundle(...args)
  await rm(join(fixture.profile, 'pnpm-lock.yaml'))
  return result
}

// Medium regression: pnpm 11.28.5 removed the root dependency but left Chronos's symlink.
test('a confirmed switch installs over an orphaned development link without asking DSH to remove it', async (t) => {
  const { operations, manager, id, profile, repo, target, calls } = await registeredLink(t)
  const moduleDir = join(profile, 'node_modules/demo-plugin')
  const checkoutManifest = await readFile(join(repo, 'package.json'), 'utf8')
  await writeFile(join(profile, 'package.json'), JSON.stringify({ dependencies: {} }))
  await writeFile(join(profile, 'pnpm-lock.yaml'), "lockfileVersion: '9.0'\nimporters:\n  .: {}\n")
  manager.removeBundle = async () => ({ application: 'failed', error: { code: 'not-removable' } })
  const { installBundle } = manager
  manager.installBundle = async (spec, options) => {
    // Stand in for pnpm replacing the symlink when adding the now-unregistered package.
    assert.equal(await realpath(moduleDir), target)
    await rm(moduleDir)
    const result = await installBundle(spec, options)
    await writeFile(join(profile, 'pnpm-lock.yaml'), `importers:\n  .:\n    dependencies:\n      demo-plugin:\n        version: '${spec}'\n`)
    return result
  }

  await assert.rejects(operations.install(id), { code: 'development-link-confirmation' })
  const switched = await operations.install(id, target)
  assert.deepEqual(calls.map((call) => call.operation), ['install'])
  assert.equal(switched.repo.developmentLink, undefined)
  assert.equal(switched.repo.installedVersion, '0.0.1')
  assert.equal(switched.repo.batchEligible, true)
  assert.equal(await readFile(join(repo, 'package.json'), 'utf8'), checkoutManifest)
})

// Medium regression: a successful DSH removal may leave the same checkout symlink for pnpm add to replace.
test('a confirmed switch completes when DSH removes the records but pnpm leaves the original link', async (t) => {
  const { operations, manager, id, profile, target, calls } = await registeredLink(t)
  const moduleDir = join(profile, 'node_modules/demo-plugin')
  const { installBundle } = manager
  manager.removeBundle = async (name) => {
    calls.push({ operation: 'remove', name })
    await writeFile(join(profile, 'package.json'), JSON.stringify({ dependencies: {} }))
    await rm(join(profile, 'pnpm-lock.yaml'))
    return { application: 'restart-required', restartReason: 'no-hmr' }
  }
  manager.installBundle = async (spec, options) => {
    assert.equal(await realpath(moduleDir), target)
    await rm(moduleDir)
    return installBundle(spec, options)
  }

  const switched = await operations.install(id, target)
  assert.deepEqual(calls.map((call) => call.operation), ['remove', 'install'])
  assert.equal(switched.repo.developmentLink, undefined)
  assert.equal(switched.repo.restartPending, true)
})

test('a confirmed switch removes the linked dependency and verifies the packaged resolution at the same version', async (t) => {
  const fixture = await registeredLink(t)
  const { operations, manager, id, profile, repo, target, calls } = fixture
  const { removeBundle, installBundle } = manager
  const devManifest = await readFile(join(repo, 'package.json'), 'utf8')
  manager.removeBundle = async (...args) => ({
    ...await removeFixtureLock({ profile, removeBundle }, ...args), application: 'restart-required', restartReason: 'no-hmr',
  })
  manager.installBundle = async (spec, options) => {
    const result = await installBundle(spec, options)
    const moduleDir = join(profile, 'node_modules/demo-plugin')
    const installed = await readFile(join(moduleDir, 'package.json'), 'utf8')
    const virtualStore = join(profile, 'node_modules/.pnpm/demo-plugin@file+archive/node_modules/demo-plugin')
    await rm(moduleDir, { recursive: true })
    await mkdir(virtualStore, { recursive: true })
    await writeFile(join(virtualStore, 'package.json'), installed)
    await symlink(virtualStore, moduleDir, 'junction')
    // Side importer and another root dependency both use link:; neither is our plugin.
    await writeFile(join(profile, 'pnpm-lock.yaml'), `lockfileVersion: '9.0'\nimporters:\n  .:\n    dependencies:\n      demo-plugin:\n        specifier: '${spec}'\n        version: 'file:${relative(profile, spec.slice(5))}'\n      other:\n        specifier: link:../../../repo\n        version: link:../../../repo\n  nested:\n    dependencies:\n      demo-plugin:\n        specifier: link:../../../repo\n        version: link:../../../repo\n`)
    return result
  }

  const switched = await operations.install(id, target)
  assert.deepEqual(calls.map((call) => call.operation), ['remove', 'install'])
  assert.equal(await readFile(join(repo, 'package.json'), 'utf8'), devManifest)
  assert.equal(switched.install.version, '0.0.1')
  assert.equal(switched.result.application, 'restart-required')
  assert.equal(switched.repo.restartPending, true)
  const [current] = (await operations.list()).repos
  assert.equal((await lstat(join(profile, 'node_modules/demo-plugin'))).isSymbolicLink(), true)
  assert.equal(current.developmentLink, undefined, 'a symlink into the package store is normal')
  assert.equal(current.batchEligible, true)
  assert.equal(current.lastInstall.tarball, calls[1].spec.slice(5))
})

test('switching from a live cache checkout preserves its development files', async (t) => {
  const fixture = await bundleFixture(t)
  const { operations, manager, repo, clones, profile } = fixture
  const { repo: registered } = await operations.register({ url: repo })
  const cache = join(clones, 'repo')
  const before = git(cache, 'rev-parse', 'HEAD')
  await writeFile(join(cache, 'index.js'), '// unsaved development work\n')
  await linkDevelopment({ profile, repo: cache }, `link:${relative(profile, cache)}`)
  const remoteCommit = await advanceBundle(repo)
  const { removeBundle } = manager
  manager.removeBundle = (...args) => removeFixtureLock({ profile, removeBundle }, ...args)
  const result = await operations.install(registered.id, await realpath(cache))
  assert.equal(result.install.commit, remoteCommit)
  assert.equal(git(cache, 'rev-parse', 'HEAD'), before)
  assert.equal(await readFile(join(cache, 'index.js'), 'utf8'), '// unsaved development work\n')
})

test('an on-disk redirect to a local build is a development link even without a lock link', async (t) => {
  const fixture = await bundleFixture(t)
  const { operations, calls, repo, base, profile } = fixture
  const { repo: registered } = await operations.register({ url: repo })
  const { install } = await operations.install(registered.id)
  const build = join(base, 'exported-build')
  await mkdir(build)
  await writeFile(join(build, 'package.json'), await readFile(join(repo, 'package.json')))
  await linkDevelopment({ profile, repo: build }, `file:${install.tarball}`)
  await writeFile(join(profile, 'pnpm-lock.yaml'), `importers:\n  .:\n    dependencies:\n      demo-plugin:\n        version: 'file:${relative(profile, install.tarball)}'\n`)
  assert.equal((await operations.list()).repos[0].developmentLink, await realpath(build))
  await assert.rejects(operations.install(registered.id), { code: 'development-link-confirmation' })
  assert.deepEqual(calls.map((call) => call.operation), ['install'])
})

test('a failed removal or tarball validation never reaches package installation', async (t) => {
  const { operations, manager, id, target, calls, profile } = await registeredLink(t)
  const original = manager.removeBundle
  manager.removeBundle = async () => ({ application: 'failed', error: { code: 'stop-profile' } })
  await assert.rejects(operations.install(id, target), { code: 'switch-stop-profile' })
  assert.deepEqual(calls, [])
  manager.removeBundle = async () => ({ application: 'failed', error: { code: 'bundle-in-use' } })
  await assert.rejects(operations.install(id, target), { code: 'uninstall-failed', detail: 'bundle-in-use' })
  manager.removeBundle = async () => ({ application: 'applied' })
  await assert.rejects(operations.install(id, target), { code: 'uninstall-failed' })
  assert.equal(await realpath(join(profile, 'node_modules/demo-plugin')), target)
  assert.deepEqual(calls, [])
  manager.removeBundle = original
  await writeFile(join(profile, 'pnpm-lock.yaml'), 'importers: [')
  await assert.rejects(operations.install(id, target), { code: 'profile-resolution' })
  assert.deepEqual(calls, [])
})

// Medium regression: only the confirmed checkout may remain when removal finishes.
test('a switch refuses to overwrite a different checkout that appears during removal', async (t) => {
  const { operations, manager, id, profile, target, calls, base } = await registeredLink(t)
  const { removeBundle } = manager
  const replacement = join(base, 'different-checkout')
  await mkdir(replacement)
  const moduleDir = join(profile, 'node_modules/demo-plugin')
  manager.removeBundle = async (...args) => {
    const result = await removeFixtureLock({ profile, removeBundle }, ...args)
    await symlink(replacement, moduleDir, 'junction')
    return result
  }
  await assert.rejects(operations.install(id, target), { code: 'uninstall-failed' })
  assert.deepEqual(calls.map((call) => call.operation), ['remove'])
  assert.equal(await realpath(moduleDir), await realpath(replacement))
})

test('a missing bundle patch is rejected before the linked package is removed', async (t) => {
  const fixture = await bundleFixture(t, './modules/extra/cordis.patch.yml', ['index.js'])
  const { operations, calls, repo } = fixture
  const { repo: registered } = await operations.register({ url: repo })
  await linkDevelopment(fixture, `link:${relative(fixture.profile, repo)}`)
  await assert.rejects(operations.install(registered.id, await realpath(repo)), { code: 'not-bundle' })
  assert.deepEqual(calls, [])
})

test('a failed installation after removal persists a truthful card and can be retried without removing again', async (t) => {
  const { operations, manager, store, id, target, calls, profile, base } = await registeredLink(t)
  const { removeBundle, installBundle } = manager
  manager.removeBundle = async (...args) => ({
    ...await removeFixtureLock({ profile, removeBundle }, ...args), application: 'restart-required', restartReason: 'no-hmr',
  })
  manager.installBundle = async (spec) => {
    calls.push({ operation: 'install', spec })
    return { application: 'failed', error: { detail: 'installation did not finish' } }
  }
  await assert.rejects(operations.install(id, target), { code: 'switch-install-failed', detail: 'installation did not finish' })
  assert.equal(store.find(id).lastInstall, undefined)
  const reopened = await openStore({})
  t.after(() => reopened.close())
  const resumed = createOperations({ get: (name) => name === 'pluginManager' ? manager : undefined }, reopened)
  const [failed] = (await resumed.list()).repos
  assert.equal(failed.installed, false)
  assert.equal(failed.batchEligible, false)
  assert.equal(failed.developmentLink, undefined)
  assert.deepEqual(failed.switchFailure, { detail: 'installation did not finish', restartPending: true })
  const otherProfile = join(base, 'other-profile')
  await mkdir(otherProfile)
  await writeFile(join(otherProfile, 'package.json'), '{}')
  const other = createOperations({ get: (name) => name === 'profileContext' ? { dir: otherProfile } : undefined }, reopened)
  assert.equal((await other.list()).repos[0].switchFailure, undefined)

  manager.installBundle = installBundle
  const result = await resumed.install(id)
  assert.deepEqual(calls.map((call) => call.operation), ['remove', 'install', 'install'])
  assert.equal(result.repo.switchFailure, undefined)
  assert.equal(result.repo.restartPending, true)
})

test('a removal error after the dependency disappeared stops the switch and leaves a retry', async (t) => {
  const { operations, manager, id, target, calls, profile } = await registeredLink(t)
  const { removeBundle } = manager
  manager.removeBundle = async (...args) => {
    await removeFixtureLock({ profile, removeBundle }, ...args)
    return { application: 'failed', error: { detail: 'profile reload failed' } }
  }
  await assert.rejects(operations.install(id, target), { code: 'switch-install-failed', detail: 'profile reload failed' })
  assert.deepEqual(calls.map((call) => call.operation), ['remove'])
  const [failed] = (await operations.list()).repos
  assert.equal(failed.installed, false)
  assert.deepEqual(failed.switchFailure, { detail: 'profile reload failed', restartPending: true })
  await operations.install(id)
  assert.deepEqual(calls.map((call) => call.operation), ['remove', 'install'])
})

test('retry removes its own incomplete archive before re-adding the same tarball', async (t) => {
  const fixture = await bundleFixture(t)
  const { operations, manager, calls, profile, store } = fixture
  const { repo: gitSource } = await operations.register({ url: fixture.repo })
  const { install } = await operations.install(gitSource.id)
  await operations.remove(gitSource.id)
  // A legacy tarball entry (registered before archives stopped being a
  // registration source) still uses its fixed archive path.
  const legacyId = 'legacy-tgz'
  await store.add({
    id: legacyId,
    packageName: 'demo-plugin',
    name: 'demo-plugin',
    source: 'tgz',
    path: install.tarball,
    buildCommand: '',
    addedAt: new Date().toISOString(),
  })
  const target = await realpath(fixture.repo)
  await linkDevelopment(fixture, `link:${relative(profile, target)}`)
  const { installBundle, removeBundle } = manager
  manager.removeBundle = async (...args) => {
    const result = await removeBundle(...args)
    await rm(join(profile, 'pnpm-lock.yaml'), { force: true })
    return result
  }
  manager.installBundle = async (spec, options) => {
    await installBundle(spec, options)
    return { application: 'failed', error: { detail: 'temporary enable failure' } }
  }
  await assert.rejects(operations.install(legacyId, target), { code: 'switch-install-failed' })
  const [failed] = (await operations.list()).repos
  assert.equal(failed.installed, true)
  assert.equal(failed.tracked, false)
  const manifestPath = join(profile, 'package.json')
  const incompleteManifest = await readFile(manifestPath, 'utf8')
  await writeFile(manifestPath, JSON.stringify({ dependencies: { 'demo-plugin': 'file:../another.tgz' } }))
  const beforeStaleRetry = calls.length
  await assert.rejects(operations.install(legacyId), { code: 'switch-dependency-changed' })
  assert.equal(calls.length, beforeStaleRetry, 'retry must not replace a package changed outside the installer')
  await writeFile(manifestPath, incompleteManifest)
  manager.installBundle = async (spec, options) => {
    const before = JSON.parse(await readFile(join(profile, 'package.json'), 'utf8'))
    assert.equal(before.dependencies['demo-plugin'], undefined, 'manager refuses to re-add the same saved archive')
    return installBundle(spec, options)
  }
  const start = calls.length
  const result = await operations.install(legacyId)
  assert.deepEqual(calls.slice(start).map((call) => call.operation), ['remove', 'install'])
  assert.equal(result.repo.switchFailure, undefined)
  assert.equal(result.install.tarball, await realpath(install.tarball))
})

test('a manager success cannot leave the switched package pointing at the same-version checkout', async (t) => {
  const { operations, manager, id, target, profile, repo } = await registeredLink(t)
  const { removeBundle, installBundle } = manager
  manager.removeBundle = (...args) => removeFixtureLock({ profile, removeBundle }, ...args)
  manager.installBundle = async (spec, options) => {
    const result = await installBundle(spec, options)
    await linkDevelopment({ profile, repo }, spec)
    await writeFile(join(profile, 'pnpm-lock.yaml'), `importers:\n  .:\n    dependencies:\n      demo-plugin:\n        version: '${spec}'\n`)
    return result
  }
  await assert.rejects(operations.install(id, target), { code: 'switch-install-failed' })
  const [failed] = (await operations.list()).repos
  assert.equal(failed.developmentLink, target)
  assert.equal(failed.lastInstall, undefined)
  assert.equal(failed.batchEligible, false)
  assert.match(failed.switchFailure.detail, /still resolves to a development checkout/)
})

test('a successful manager response does not record an unverified same-version installation', async (t) => {
  const { operations, manager, store, id, target, profile } = await registeredLink(t)
  const { removeBundle, installBundle } = manager
  manager.removeBundle = (...args) => removeFixtureLock({ profile, removeBundle }, ...args)
  manager.installBundle = async (spec, options) => {
    const result = await installBundle(spec, options)
    await writeFile(join(profile, 'node_modules/demo-plugin/package.json'), '{"name":"wrong-plugin","version":"0.0.1"}')
    return result
  }
  await assert.rejects(operations.install(id, target), { code: 'switch-install-failed' })
  assert.equal(store.find(id).lastInstall, undefined)
  const [failed] = (await operations.list()).repos
  assert.equal(failed.installed, true, 'the package remains declared but not verified')
  assert.equal(failed.tracked, false)
  assert.match(failed.switchFailure.detail, /name or version/)
})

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

// Medium spec: a request that overlaps a batch waits for it instead of changing the profile underneath.
test('overlapping installer mutations queue behind the batch', async (t) => {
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
  await Promise.race([entered.promise, batch])
  const settled = []
  const track = (name, promise) => {
    promise.then((value) => settled.push([name, 'ok', value]), (error) => settled.push([name, 'error', error]))
    return promise
  }
  const install = track('install', operations.install(registered.repo.id))
  const check = track('check', operations.checkAll())
  const update = track('update', operations.updateAll())
  await new Promise((resolve) => setTimeout(resolve, 50))
  assert.deepEqual(settled, [], 'queued requests wait for the batch')
  release.resolve()
  assert.equal((await batch).updated.length, 1)
  assert.equal((await install).result.application, 'applied')
  assert.equal((await check).repos[0].status, 'current')
  assert.equal((await update).current, 1)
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
    githubIp: ' 192.0.2.4 ',
    httpsProxy: 'socks5://127.0.0.1:1080',
    skipTlsVerify: false,
    installerTarball: 'https://example.com/dk-dsh-installer-1.0.0.tgz',
  })
  assert.equal(saved.settings.gitCaFile, '/tmp/network-ca.pem')
  assert.equal(saved.settings.githubIp, '192.0.2.4')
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
  await reject({ githubIp: '192.0.2.1:443' }, /githubIp/)
  await reject({ githubIp: 123 }, /githubIp/)
  await assert.rejects(operations.testConnection({ githubIp: 'host.example' }), { code: 'invalid-settings' })
  assert.equal((await operations.settings({ ...valid, githubIp: '' })).settings.githubIp, '')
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
