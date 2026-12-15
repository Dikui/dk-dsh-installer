import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, stat, writeFile } from 'node:fs/promises'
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
  return { operations, calls, repo, archive, out, base, profile, store, manager }
}

/** @returns {Promise<Record<string, string>>} Selected tarball entries by package-relative path. */
async function tarballFiles(tarball) {
  const names = execFileSync('tar', ['-tzf', tarball], { encoding: 'utf8' }).trim().split('\n')
  const files = {}
  for (const name of names) {
    if (!name.startsWith('package/') || name.endsWith('/')) continue
    files[name.slice('package/'.length)] = execFileSync('tar', ['-xOf', tarball, name], { encoding: 'utf8' })
  }
  return files
}

test('missing runtime exports stop installation before changing the profile, even with an icon', async t => {
  const { operations, repo, calls } = await localFixture(t)
  const path = join(repo, 'package.json')
  const manifest = JSON.parse(await readFile(path, 'utf8'))
  manifest.scripts = { build: 'node build.js' }
  manifest.exports = { '.': { types: './index.js', import: './dist/host.js' }, './client': './dist/client.js', './icon': './icon.svg' }
  await writeFile(join(repo, 'icon.svg'), '<svg/>')
  await writeFile(path, JSON.stringify(manifest))
  git(repo, 'add', '.')
  git(repo, 'commit', '-qm', 'declare compiled entry points')
  const { repo: entry } = await operations.register({ path: repo })
  assert.equal(entry.buildSuggested, true)
  await assert.rejects(operations.install(entry.id), { code: 'missing-runtime-entry', detail: 'dist/host.js, dist/client.js' })
  await mkdir(join(repo, 'dist'))
  await writeFile(join(repo, 'dist/host.js'), 'export {}')
  git(repo, 'add', '.')
  git(repo, 'commit', '-qm', 'host only')
  await assert.rejects(operations.install(entry.id), { code: 'missing-runtime-entry', detail: 'dist/client.js' })
  assert.equal(calls.length, 0)
  await writeFile(join(repo, 'dist/client.js'), 'export {}')
  git(repo, 'add', '.')
  git(repo, 'commit', '-qm', 'complete build')
  assert.equal((await operations.install(entry.id)).repo.status, 'current')
})

test('an external archive replacement shows the actual disk version without assuming a commit', async t => {
  const { operations, repo, profile } = await localFixture(t)
  const { repo: entry } = await operations.register({ path: repo })
  await operations.install(entry.id)
  const path = join(profile, 'package.json')
  const manifest = JSON.parse(await readFile(path, 'utf8'))
  manifest.dependencies[entry.packageName] = 'file:other.tgz'
  await writeFile(path, JSON.stringify(manifest))
  await writeFile(join(profile, 'node_modules', entry.packageName, 'package.json'), JSON.stringify({ name: entry.packageName, version: '2.0.3' }))
  const [changed] = (await operations.list()).repos
  assert.equal(changed.archiveMismatch, true)
  assert.equal(changed.installedVersion, '2.0.3')
  assert.equal(changed.packageVersion, '0.0.1')
  assert.equal(changed.tracked, false)
  assert.equal(changed.batchEligible, false)
})

// Small spec: a local git working tree is a first-class source, not a remote URL.
test('registers and installs a local git repository that has no remotes', async (t) => {
  const { operations, calls, repo, archive } = await localFixture(t)
  assert.equal(git(repo, 'remote').trim(), '')

  const registered = await operations.register({ source: 'local-git', path: repo, branch: 'main' })
  assert.equal(registered.repo.source, 'local-git')
  assert.equal(registered.repo.packageName, 'demo-plugin')
  assert.equal(registered.repo.url, undefined)
  assert.equal(registered.repo.path, await realpath(repo))
  assert.equal(registered.repo.branch, 'main')
  assert.equal(registered.repo.status, 'not-installed')

  const installed = await operations.install(registered.repo.id)
  assert.equal(installed.install.version, '0.0.1')
  assert.equal(installed.install.commit, git(repo, 'rev-parse', 'main'))
  assert.match(calls[0].spec, /^file:.*demo-plugin-0\.0\.1\.tgz$/)
  assert.ok(calls[0].spec.slice('file:'.length).startsWith(archive))
  assert.equal(installed.repo.status, 'current')
  assert.equal(installed.repo.branch, 'main')
  const listed = (await operations.list()).repos[0]
  assert.equal(listed.source, 'local-git')
  assert.equal(listed.branch, 'main')
  assert.equal(listed.lastInstall.commit, installed.install.commit)
})

// Medium spec: local git installs the selected branch's latest commit, not the
// checked-out branch and never the staged, unstaged or untracked worktree.
test('installs the selected local branch snapshot and leaves the worktree untouched', async (t) => {
  const { operations, repo } = await localFixture(t)
  const mainCommit = git(repo, 'rev-parse', 'main')

  // Another branch gains committed content and a different package version.
  git(repo, 'checkout', '-q', '-b', 'feature')
  await bumpVersion(repo, '0.0.9')
  await writeFile(join(repo, 'feature.js'), 'export const feature = true\n')
  git(repo, 'add', 'feature.js')
  git(repo, 'commit', '-q', '-m', 'feature work')
  const featureCommit = git(repo, 'rev-parse', 'HEAD')

  // Leave every kind of local change while feature is checked out.
  await writeFile(join(repo, 'index.js'), 'export const unstaged = true\n')
  await writeFile(join(repo, 'staged.js'), 'export const staged = true\n')
  git(repo, 'add', 'staged.js')
  await writeFile(join(repo, 'untracked.js'), 'export const untracked = true\n')
  const worktreeBefore = git(repo, 'status', '--porcelain')
  const indexBefore = await readFile(join(repo, 'index.js'), 'utf8')

  // Select main even though feature is checked out.
  const { repo: registered } = await operations.register({ path: repo, branch: 'main' })
  assert.equal(registered.branch, 'main')
  assert.equal(registered.packageVersion, '0.0.1')

  const checked = await operations.checkAll()
  assert.equal(checked.repos[0].status, 'not-installed')
  assert.equal(checked.repos[0].branch, 'main')
  assert.equal(checked.repos[0].commit, mainCommit)

  const installed = await operations.install(registered.id)
  assert.equal(installed.install.version, '0.0.1')
  assert.equal(installed.install.commit, mainCommit)
  assert.equal(installed.install.dirty, undefined)
  assert.equal(installed.repo.branch, 'main')

  const files = await tarballFiles(installed.install.tarball)
  assert.match(files['index.js'], /export function apply\(\)/)
  assert.equal(files['staged.js'], undefined)
  assert.equal(files['untracked.js'], undefined)
  assert.equal(files['feature.js'], undefined)
  assert.equal(JSON.parse(files['package.json']).version, '0.0.1')

  // The developer's checkout is exactly where it was.
  assert.equal(git(repo, 'rev-parse', '--abbrev-ref', 'HEAD'), 'feature')
  assert.equal(git(repo, 'rev-parse', 'HEAD'), featureCommit)
  assert.equal(git(repo, 'status', '--porcelain'), worktreeBefore)
  assert.equal(await readFile(join(repo, 'index.js'), 'utf8'), indexBefore)
  assert.match(git(repo, 'diff', '--cached', '--name-only'), /staged\.js/)

  // A different branch advancing must not look like an update for the selected
  // branch; only main moving does.
  const current = await operations.checkAll()
  assert.equal(current.repos[0].status, 'current')
  assert.equal(current.repos[0].commit, mainCommit)

  git(repo, 'branch', '-f', 'main', featureCommit)
  const advanced = await operations.checkAll()
  assert.equal(advanced.repos[0].status, 'update-available')
  assert.equal(advanced.repos[0].commit, featureCommit)

  const updated = await operations.install(registered.id)
  assert.equal(updated.install.version, '0.0.9')
  assert.equal(updated.install.commit, featureCommit)
  const updatedFiles = await tarballFiles(updated.install.tarball)
  assert.match(updatedFiles['feature.js'], /feature = true/)
  assert.equal(updatedFiles['staged.js'], undefined)
  assert.equal(updatedFiles['untracked.js'], undefined)
  assert.equal(git(repo, 'status', '--porcelain'), worktreeBefore)

  // Deleting the selected branch is an explicit error, never a fallback to
  // the checked-out branch.
  git(repo, 'branch', '-D', 'main')
  const missing = await operations.checkAll()
  assert.equal(missing.repos[0].status, 'error')
  assert.equal(missing.repos[0].error, 'branch-missing')
  assert.ok(missing.repos[0].lastCheck.error)
  await assert.rejects(operations.install(registered.id), { code: 'branch-missing' })
  assert.equal(git(repo, 'rev-parse', '--abbrev-ref', 'HEAD'), 'feature')
  assert.equal(git(repo, 'status', '--porcelain'), worktreeBefore)
})

test('registration rejects a branch that does not exist locally', async (t) => {
  const { operations, repo } = await localFixture(t)
  await assert.rejects(
    operations.register({ path: repo, branch: 'release' }),
    (error) => error.code === 'branch-missing' && /release/.test(error.detail),
  )
  assert.deepEqual((await operations.list()).repos, [])
})

test('a deleted or non-repository local path becomes an error with the cause', async (t) => {
  const { operations, repo } = await localFixture(t)
  const registered = await operations.register({ path: repo, branch: 'main' })
  await operations.install(registered.repo.id)
  await rm(repo, { recursive: true, force: true })

  const [listed] = (await operations.list()).repos
  assert.equal(listed.status, 'error')
  assert.equal(listed.error, 'missing-path')
  assert.equal(listed.flags.canInstall, false)
  assert.ok(listed.errorDetail.includes(repo))
})

// Small spec: registering a plugin repository offers remote git and local git
// only; an existing archive is no longer a registration source.
test('refuses to register a local tgz archive', async (t) => {
  const { operations, repo, out } = await localFixture(t)
  const tarball = await pack(repo, out)
  await assert.rejects(operations.register({ source: 'tgz', path: tarball }), { code: 'invalid-request' })
  await assert.rejects(operations.register({ path: tarball }), { code: 'not-directory' })
  assert.deepEqual((await operations.list()).repos, [])
})

// Small spec: scanning a local checkout with no remote still yields the path
// and branch the page needs to offer a local registration action.
test('scan exposes a local checkout and its branch when no remote URL can be found', async (t) => {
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
  assert.equal(suggestion.branch, 'main')
})

test('legacy local entries without a branch keep working through the checked-out branch', async (t) => {
  const { operations, repo, store } = await localFixture(t)
  await store.add({
    id: 'legacy-local',
    packageName: 'demo-plugin',
    name: 'demo-plugin',
    source: 'local-git',
    path: await realpath(repo),
    buildCommand: '',
    addedAt: new Date().toISOString(),
  })
  const [listed] = (await operations.list()).repos
  assert.equal(listed.branch, 'main')
  assert.equal(listed.commit, git(repo, 'rev-parse', 'main'))
  const installed = await operations.install('legacy-local')
  assert.equal(installed.install.commit, git(repo, 'rev-parse', 'main'))
  assert.equal((await stat(join(repo, 'package.json'))).isFile(), true)
})

// Medium: a tracked update first records the archive it installed; when the
// next update is half-written and then fails, that recorded archive comes back
// instead of leaving the profile on the failed replacement.
async function recordedUpdate(t) {
  const fixture = await localFixture(t)
  const { operations, calls, repo } = fixture
  const { repo: entry } = await operations.register({ path: repo })
  const first = await operations.install(entry.id)
  // Only a record that identifies what was installed can be restored later;
  // a legacy record without that identity never is.
  assert.equal(typeof first.install.archiveDigest, 'string')
  const recorded = first.install
  await writeFile(join(repo, 'index.js'), 'export const second = true\n')
  git(repo, 'add', 'index.js')
  git(repo, 'commit', '-qm', 'second update')
  return { ...fixture, id: entry.id, recorded }
}

/**
 * Make the update's own archive save in the profile and then fail, while the
 * archive the update replaced still installs: that is what an activation error
 * after a package save looks like.
 */
function halfWriteThenFail(manager, calls, replaced) {
  const install = manager.installBundle
  manager.installBundle = async (spec, options) => {
    const result = await install(spec, options)
    if (spec === `file:${replaced}`) return result
    calls.push({ operation: 'install-failed', spec })
    throw new Error('the plugin manager failed after saving the new package')
  }
}

test('a failed update restores the last verified archive', async (t) => {
  const { operations, calls, manager, profile, store, id, recorded } = await recordedUpdate(t)
  halfWriteThenFail(manager, calls, recorded.tarball)
  const start = calls.length
  await assert.rejects(operations.install(id), (error) => {
    assert.equal(error.code, 'install-failed')
    assert.match(error.detail, /restored/)
    return true
  })
  // The half-written profile pointed at the second archive; it is back on the
  // first one, and the restoration installed it directly rather than removing
  // the package and starting over.
  const saved = JSON.parse(await readFile(join(profile, 'package.json'), 'utf8'))
  assert.equal(saved.dependencies['demo-plugin'], `file:${recorded.tarball}`)
  assert.equal(JSON.parse(await readFile(join(profile, 'node_modules/demo-plugin/package.json'), 'utf8')).version, recorded.version)
  assert.deepEqual(calls.slice(start).map((call) => call.operation), ['install', 'install-failed', 'install'])
  assert.equal(calls.at(-1).spec, `file:${recorded.tarball}`)
  // The record of the successful install is kept as it was.
  assert.deepEqual(store.find(id).lastInstall, recorded)
})

for (const damage of ['missing', 'modified']) {
  test(`a failed update refuses a ${damage} previous archive`, async t => {
    const { operations, calls, manager, id, recorded, base } = await recordedUpdate(t)
    if (damage === 'missing') {
      assert.ok((await realpath(recorded.tarball)).startsWith(`${await realpath(base)}/archive/`))
      await rm(recorded.tarball)
    } else await writeFile(recorded.tarball, 'different bytes')
    halfWriteThenFail(manager, calls, recorded.tarball)
    const start = calls.length
    await assert.rejects(operations.install(id), { code: 'install-failed', detail: /previous archive missing or modified/ })
    assert.deepEqual(calls.slice(start).map(call => call.operation), ['install', 'install-failed'])
  })
}

test('saving a build command preserves tracking and does not start installation', async t => {
  const { operations, calls, store, id, recorded } = await recordedUpdate(t)
  await operations.setBuildCommand(id, ' npm run build ')
  assert.equal(store.find(id).buildCommand, 'npm run build')
  assert.deepEqual(store.find(id).lastInstall, recorded)
  assert.equal(calls.length, 1)
})

test('a legacy install record without an archive digest is not restored', async (t) => {
  const { operations, calls, manager, profile, store, id, recorded, base } = await recordedUpdate(t)
  // A record written before archives were identified has no digest to match.
  const { archiveDigest, ...legacy } = recorded
  await store.update(id, { lastInstall: legacy })
  const legacyRecord = store.find(id).lastInstall
  halfWriteThenFail(manager, calls, recorded.tarball)
  const start = calls.length
  await assert.rejects(operations.install(id), (error) => {
    assert.equal(error.code, 'install-failed')
    assert.doesNotMatch(error.detail, /restored/)
    return true
  })
  assert.deepEqual(calls.slice(start).map((call) => call.operation), ['install', 'install-failed'])
  // The half-written second archive stays: an unidentified record cannot say
  // which archive to go back to.
  const saved = JSON.parse(await readFile(join(profile, 'package.json'), 'utf8'))
  assert.match(saved.dependencies['demo-plugin'], /demo-plugin-0\.0\.1.*\.tgz$/)
  assert.notEqual(saved.dependencies['demo-plugin'], `file:${recorded.tarball}`)
  assert.deepEqual(store.find(id).lastInstall, legacyRecord)
})

test('a failed update keeps its own error when restoring the recorded archive fails too', async (t) => {
  const { operations, calls, manager, id, recorded } = await recordedUpdate(t)
  halfWriteThenFail(manager, calls, recorded.tarball)
  const install = manager.installBundle
  manager.installBundle = async (spec, options) => {
    if (spec === `file:${recorded.tarball}`) throw new Error('pnpm could not restore the previous archive')
    return install(spec, options)
  }
  await assert.rejects(operations.install(id), (error) => {
    assert.equal(error.code, 'install-failed')
    assert.match(error.detail, /failed after saving/)
    assert.match(error.detail, /pnpm could not restore the previous archive/)
    assert.doesNotMatch(error.detail, /\brestored\b/)
    return true
  })
})
