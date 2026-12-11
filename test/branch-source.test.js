import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openStore } from '../src/store.js'
import { createOperations } from '../src/operations.js'
import { branchName, normalizeRepo, normalizeTrackingRecord } from '../src/model.js'

function git(repo, ...args) {
  return execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', timeout: 20000 }).trim()
}

async function createBundle(repo, name, version = '0.0.1') {
  await mkdir(repo, { recursive: true })
  await writeFile(join(repo, 'package.json'), JSON.stringify({
    name, version, private: true, type: 'module', dsh: { bundle: { patch: './cordis.patch.yml' } },
  }, null, 2))
  await writeFile(join(repo, 'cordis.patch.yml'), `- insert:\n    - id: ${name}\n      name: '${name}'\n`)
  await writeFile(join(repo, 'index.js'), 'export function apply() {}\n')
  git(repo, 'init', '-q', '-b', 'main')
  git(repo, 'config', 'user.email', 'test@example.com')
  git(repo, 'config', 'user.name', 'Test')
  git(repo, 'add', '.')
  git(repo, 'commit', '-q', '-m', `initial ${version}`)
}

async function commitVersion(repo, version) {
  const manifest = JSON.parse(await readFile(join(repo, 'package.json'), 'utf8'))
  manifest.version = version
  await writeFile(join(repo, 'package.json'), JSON.stringify(manifest, null, 2))
  git(repo, 'add', 'package.json')
  git(repo, 'commit', '-q', '-m', `release ${version}`)
  return git(repo, 'rev-parse', 'HEAD')
}

async function remoteFixture(t) {
  const base = await mkdtemp(join(tmpdir(), 'dki-branch-'))
  const home = join(base, 'home')
  const profile = join(home, 'profiles', 'desktop')
  const source = join(base, 'source')
  const archive = join(base, 'archive')
  const clones = join(base, 'clones')
  t.after(() => rm(base, { recursive: true, force: true }))

  await mkdir(profile, { recursive: true })
  await writeFile(join(profile, 'package.json'), JSON.stringify({ name: 'desktop', version: '0.0.0', dependencies: {} }, null, 2))
  await createBundle(source, 'demo-plugin')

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
    checkoutRoot: clones,
    scanRoots: [base],
    gitTimeoutMs: 20000,
    commandTimeoutMs: 60000,
    defaultBuildCommand: '',
  })
  return { operations, calls, source, archive, clones }
}

// A non-empty branch selection must never be silently replaced by another
// branch, including valid Git names outside the old restricted character set.
test('branch selections preserve non-empty input instead of falling back to main', () => {
  assert.equal(branchName('release'), 'release')
  assert.equal(branchName('release/1.x'), 'release/1.x')
  assert.equal(branchName('release@2024'), 'release@2024')
  assert.equal(branchName('bad branch'), 'bad branch')
  assert.equal(branchName('-danger'), '-danger')
  assert.equal(branchName('   '), undefined)

  const remote = normalizeRepo({
    id: 'a', packageName: 'pkg-a', source: 'git', url: 'https://example.com/a.git', branch: 'release@2024',
  })
  assert.equal(remote.branch, 'release@2024')
  assert.notEqual(remote.branch, 'main')

  const local = normalizeRepo({
    id: 'b', packageName: 'pkg-b', source: 'local-git', path: '/tmp/b', branch: 'release@2024',
  })
  assert.equal(local.branch, 'release@2024')

  const tracking = normalizeTrackingRecord({
    id: 'c', profileDir: '/p', packageName: 'pkg-c', repository: 'acme/pkg-c', branch: 'release@2024',
  })
  assert.equal(tracking.branch, 'release@2024')
  assert.notEqual(tracking.branch, 'main')
  assert.equal(normalizeTrackingRecord({
    id: 'd', profileDir: '/p', packageName: 'pkg-d', repository: 'acme/pkg-d',
  }).branch, 'main')
})

// Medium spec: a remote entry stays on its registered branch; commits on the
// default branch neither trigger an update nor leak into the package.
test('remote git installs and updates only the selected release branch', async (t) => {
  const { operations, calls, source } = await remoteFixture(t)
  git(source, 'branch', 'release')
  git(source, 'checkout', '-q', 'release')
  const releaseCommit = await commitVersion(source, '0.0.2')
  git(source, 'checkout', '-q', 'main')

  const registered = await operations.register({ url: source, branch: 'release' })
  assert.equal(registered.repo.branch, 'release')
  assert.equal(registered.repo.packageVersion, '0.0.2')

  const installed = await operations.install(registered.repo.id)
  assert.equal(installed.install.version, '0.0.2')
  assert.equal(installed.install.commit, releaseCommit)
  assert.equal(installed.repo.branch, 'release')

  // A new default-branch commit is not an update for release.
  await commitVersion(source, '0.0.3')
  const current = await operations.checkAll()
  assert.equal(current.repos[0].status, 'current')
  assert.equal(current.repos[0].commit, releaseCommit)

  // Only a new release commit triggers the update and reaches the tarball.
  git(source, 'checkout', '-q', 'release')
  const nextRelease = await commitVersion(source, '0.0.4')
  git(source, 'checkout', '-q', 'main')
  const available = await operations.checkAll()
  assert.equal(available.repos[0].status, 'update-available')
  assert.equal(available.repos[0].commit, nextRelease)

  const updated = await operations.install(registered.repo.id)
  assert.equal(updated.install.version, '0.0.4')
  assert.equal(updated.install.commit, nextRelease)
  assert.equal(calls.at(-1).options.expected.version, '0.0.4')

  // Deleting the selected branch is an explicit error, never a fallback to main.
  git(source, 'branch', '-D', 'release')
  const missing = await operations.checkAll()
  assert.equal(missing.repos[0].status, 'error')
  assert.ok(missing.repos[0].lastCheck.error)
  await assert.rejects(operations.install(registered.repo.id), (error) =>
    error.code === 'fetch-failed' || error.code === 'branch-missing')
})

test('a valid Git branch outside the old character set installs from that branch', async (t) => {
  const { operations, source } = await remoteFixture(t)
  git(source, 'branch', 'release@2024')
  git(source, 'checkout', '-q', 'release@2024')
  const commit = await commitVersion(source, '0.0.5')
  git(source, 'checkout', '-q', 'main')

  const registered = await operations.register({ url: source, branch: 'release@2024' })
  assert.equal(registered.repo.branch, 'release@2024')
  const installed = await operations.install(registered.repo.id)
  assert.equal(installed.install.version, '0.0.5')
  assert.equal(installed.install.commit, commit)
})
