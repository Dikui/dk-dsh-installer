import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { copyFile, mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openStore } from '../src/store.js'
import { createOperations } from '../src/operations.js'

function git(repo, ...args) {
  return execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', timeout: 20000 }).trim()
}

async function createBundle(repo, name = 'demo-plugin') {
  await mkdir(repo, { recursive: true })
  await writeFile(join(repo, 'package.json'), JSON.stringify({
    name, version: '0.0.1', private: true, type: 'module', dsh: { bundle: { patch: './cordis.patch.yml' } },
  }, null, 2))
  await writeFile(join(repo, 'cordis.patch.yml'), `- insert:\n    - id: ${name}\n      name: '${name}'\n`)
  await writeFile(join(repo, 'index.js'), 'export function apply() {}\n')
  git(repo, 'init', '-q', '-b', 'main')
  git(repo, 'config', 'user.email', 'test@example.com')
  git(repo, 'config', 'user.name', 'Test')
  git(repo, 'add', '.')
  git(repo, 'commit', '-q', '-m', 'initial')
}

async function bumpVersion(repo, version) {
  const manifest = JSON.parse(await readFile(join(repo, 'package.json'), 'utf8'))
  manifest.version = version
  await writeFile(join(repo, 'package.json'), JSON.stringify(manifest, null, 2))
  git(repo, 'add', 'package.json')
  git(repo, 'commit', '-q', '-m', `bump ${version}`)
}

/** @returns {Promise<string>} Path of the single tarball npm produced into `out`. */
async function pack(repo, out) {
  await mkdir(out, { recursive: true })
  execFileSync('npm', ['pack', '--pack-destination', out], { cwd: repo, encoding: 'utf8', timeout: 60000 })
  const [name] = (await readdir(out)).filter((entry) => entry.endsWith('.tgz'))
  assert.ok(name, 'npm pack produced a tarball')
  return join(out, name)
}

async function localFixture(t) {
  const base = await mkdtemp(join(tmpdir(), 'dki-local-'))
  const home = join(base, 'home')
  const profile = join(home, 'profiles', 'desktop')
  const repo = join(base, 'repo')
  const archive = join(base, 'archive')
  const out = join(base, 'out')
  t.after(() => rm(base, { recursive: true, force: true }))

  await mkdir(profile, { recursive: true })
  await mkdir(out, { recursive: true })
  await writeFile(join(profile, 'package.json'), JSON.stringify({ name: 'desktop', version: '0.0.0', dependencies: {} }, null, 2))
  await createBundle(repo)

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
  // Stand in for the profile plugin manager; git and npm tarballs are real.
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
    fetchInstaller: async () => new Response(null, { status: 503 }),
  })
  await operations.settings({
    archiveRoot: archive,
    checkoutRoot: join(base, 'clones'),
    scanRoots: [base],
    gitTimeoutMs: 20000,
    commandTimeoutMs: 60000,
    defaultBuildCommand: '',
    autoCheckMinutes: 0,
  })
  return { operations, calls, repo, archive, out, base, profile }
}

// Small spec: a local git working tree is a first-class source, not a remote URL.
test('registers and installs a local git repository that has no remotes', async (t) => {
  const { operations, calls, repo, archive } = await localFixture(t)
  assert.equal(git(repo, 'remote').trim(), '')

  const registered = await operations.register({ source: 'local-git', path: repo })
  assert.equal(registered.repo.source, 'local-git')
  assert.equal(registered.repo.packageName, 'demo-plugin')
  assert.equal(registered.repo.url, undefined)
  assert.equal(registered.repo.path, await realpath(repo))
  assert.equal(registered.repo.status, 'not-installed')

  const installed = await operations.install(registered.repo.id)
  assert.equal(installed.install.version, '0.0.1')
  assert.equal(installed.install.commit, git(repo, 'rev-parse', 'HEAD'))
  assert.match(calls[0].spec, /^file:.*demo-plugin-0\.0\.1\.tgz$/)
  assert.ok(calls[0].spec.slice('file:'.length).startsWith(archive))
  assert.equal(installed.repo.status, 'current')
  assert.equal((await operations.list()).repos[0].source, 'local-git')
})

// Small spec: check compares HEAD, reports a dirty worktree without failing, and
// the install demonstrably contains the uncommitted working-tree state.
test('local git check reports commits and dirty worktrees and installs them', async (t) => {
  const { operations, repo } = await localFixture(t)
  const { repo: registered } = await operations.register({ path: repo })
  await operations.install(registered.id)

  await writeFile(join(repo, 'index.js'), 'export const uncommitted = true\n')
  const dirtyCheck = await operations.checkAll()
  assert.equal(dirtyCheck.repos[0].status, 'current')
  assert.equal(dirtyCheck.repos[0].dirty, true)
  assert.equal(dirtyCheck.repos[0].lastCheck.dirty, true)
  assert.equal(dirtyCheck.repos[0].error, undefined)

  const withDirty = await operations.install(registered.id)
  assert.equal(withDirty.install.dirty, true)
  const packedSource = execFileSync('tar', ['-xOf', withDirty.install.tarball, 'package/index.js'], { encoding: 'utf8' })
  assert.match(packedSource, /uncommitted = true/)

  await bumpVersion(repo, '0.0.2')
  const checked = await operations.checkAll()
  assert.equal(checked.repos[0].status, 'update-available')
  assert.equal(checked.repos[0].flags.hasUpdate, true)

  const updated = await operations.install(registered.id)
  assert.equal(updated.install.version, '0.0.2')
  assert.equal(updated.install.commit, git(repo, 'rev-parse', 'HEAD'))
  assert.equal(updated.repo.status, 'current')
})

test('a deleted or non-repository local path becomes an error with the cause', async (t) => {
  const { operations, repo } = await localFixture(t)
  const { repo: registered } = await operations.register({ path: repo })
  await operations.install(registered.id)
  await rm(repo, { recursive: true, force: true })

  const [listed] = (await operations.list()).repos
  assert.equal(listed.status, 'error')
  assert.equal(listed.error, 'missing-path')
  assert.equal(listed.flags.canInstall, false)
  assert.ok(listed.errorDetail.includes(repo))
})

// Small spec: a registered tarball installs directly and is compared by content.
test('registers an existing tgz, detects replacement, and reports a missing archive', async (t) => {
  const { operations, calls, repo, out } = await localFixture(t)
  const tarball = await pack(repo, out)

  const registered = await operations.register({ source: 'tgz', path: tarball })
  assert.equal(registered.repo.source, 'tgz')
  assert.equal(registered.repo.url, undefined)
  assert.equal(registered.repo.status, 'not-installed')

  const installed = await operations.install(registered.repo.id)
  assert.equal(installed.install.version, '0.0.1')
  assert.equal(installed.install.tarball, await realpath(tarball))
  assert.equal(typeof installed.install.digest, 'string')
  assert.equal(calls[0].spec, `file:${await realpath(tarball)}`)
  assert.equal(installed.repo.status, 'current')

  await bumpVersion(repo, '0.0.2')
  const next = await pack(repo, join(out, 'next'))
  await copyFile(next, tarball)
  const checked = await operations.checkAll()
  assert.equal(checked.repos[0].status, 'update-available')
  assert.equal(checked.repos[0].flags.hasUpdate, true)

  const updated = await operations.install(registered.repo.id)
  assert.equal(updated.install.version, '0.0.2')

  await rm(tarball, { force: true })
  const [missing] = (await operations.list()).repos
  assert.equal(missing.status, 'archive-missing')
  assert.equal(missing.flags.canInstall, false)
  assert.ok(missing.errorDetail.includes(tarball))
})

// Small spec: scanning a local checkout with no remote still yields the path the
// page needs to offer a local registration action.
test('scan exposes a local checkout when no remote URL can be found', async (t) => {
  const { operations, repo, profile } = await localFixture(t)
  await writeFile(join(profile, 'package.json'), JSON.stringify({
    name: 'desktop', version: '0.0.0', dependencies: { 'demo-plugin': `file:${repo}` },
  }, null, 2))

  const { suggestions } = await operations.scan()
  const suggestion = suggestions.find((item) => item.packageName === 'demo-plugin')
  assert.ok(suggestion)
  assert.equal(suggestion.url, undefined)
  assert.equal(suggestion.found, false)
  assert.equal(suggestion.checkout, await realpath(repo))
})
