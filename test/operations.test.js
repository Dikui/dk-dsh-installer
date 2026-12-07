import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openStore } from '../src/store.js'
import { createOperations } from '../src/operations.js'

const cleanups = []

test.after(async () => {
  for (const cleanup of cleanups.reverse()) {
    try {
      await cleanup()
    } catch {
      // Best effort in a temporary directory.
    }
  }
})

function git(repo, ...args) {
  return execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' }).trim()
}

test('registers, installs, and uninstalls a built plugin tarball', async () => {
  const base = await mkdtemp(join(tmpdir(), 'dki-operations-'))
  const home = join(base, 'home')
  const profile = join(home, 'profiles', 'desktop')
  const repo = join(base, 'repo')
  const archive = join(base, 'archive')
  const checkouts = join(base, 'checkouts')
  cleanups.push(() => rm(base, { recursive: true, force: true }))

  await mkdir(profile, { recursive: true })
  await mkdir(repo, { recursive: true })
  await writeFile(join(profile, 'package.json'), JSON.stringify({ name: 'desktop', version: '0.0.0', dependencies: {} }, null, 2))
  await writeFile(join(repo, 'package.json'), JSON.stringify({
    name: 'demo-plugin',
    version: '0.0.1',
    private: true,
    type: 'module',
    dsh: { bundle: { patch: './cordis.patch.yml' } },
  }, null, 2))
  await writeFile(join(repo, 'cordis.patch.yml'), "- insert:\n    - id: demo-plugin\n      name: 'demo-plugin'\n")
  await writeFile(join(repo, 'index.js'), 'export function apply() {}\n')
  git(repo, 'init', '-q')
  git(repo, 'config', 'user.email', 'test@example.com')
  git(repo, 'config', 'user.name', 'Test')
  git(repo, 'add', '.')
  git(repo, 'commit', '-q', '-m', 'initial')

  const previousHome = process.env.DSH_HOME
  const previousProfile = process.env.DSH_PROFILE_DIR
  const previousName = process.env.DSH_PROFILE
  process.env.DSH_HOME = home
  process.env.DSH_PROFILE_DIR = profile
  process.env.DSH_PROFILE = 'desktop'
  cleanups.push(() => {
    if (previousHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previousHome
    if (previousProfile === undefined) delete process.env.DSH_PROFILE_DIR
    else process.env.DSH_PROFILE_DIR = previousProfile
    if (previousName === undefined) delete process.env.DSH_PROFILE
    else process.env.DSH_PROFILE = previousName
  })

  const store = await openStore({})
  cleanups.push(() => store.close())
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
  const operations = createOperations({ get: (name) => (name === 'pluginManager' ? manager : undefined) }, store)

  await assert.rejects(operations.settings({
    archiveRoot: archive,
    checkoutRoot: checkouts,
    scanRoots: [base],
    gitTimeoutMs: 20000,
    commandTimeoutMs: 60000,
    autoCheckMinutes: 12.5,
  }), (error) => error?.code === 'invalid-settings' && /autoCheckMinutes/.test(error?.detail ?? ''))

  await operations.settings({
    archiveRoot: archive,
    checkoutRoot: checkouts,
    scanRoots: [base],
    gitTimeoutMs: 20000,
    commandTimeoutMs: 60000,
    defaultBuildCommand: '',
  })

  const registered = await operations.register({ path: repo })
  assert.equal(registered.repo.packageName, 'demo-plugin')
  assert.equal(registered.repo.status, 'not-installed')

  const installed = await operations.install(registered.repo.id)
  assert.equal(calls[0].operation, 'install')
  assert.match(calls[0].spec, /^file:.*demo-plugin-0\.0\.1\.tgz$/)
  assert.deepEqual(calls[0].options.expected, { name: 'demo-plugin', version: '0.0.1' })
  assert.equal(installed.repo.status, 'current')
  assert.equal(installed.install.version, '0.0.1')
  assert.equal(installed.install.application, 'applied')
  assert.ok(installed.install.tarball.startsWith(archive))

  const listed = await operations.list()
  assert.equal(listed.repos[0].installed, true)
  assert.equal(listed.repos[0].status, 'current')
  assert.equal(listed.settings.autoCheckMinutes, 10)

  const uninstalled = await operations.uninstall(registered.repo.id)
  assert.equal(calls[1].operation, 'remove')
  assert.equal(uninstalled.stillInstalled, false)
  assert.equal(uninstalled.repo.installed, false)
})
