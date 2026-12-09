import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after } from 'node:test'
import test from 'node:test'

import {
  activationState,
  attemptActivation,
  disposeActivation,
  resolveProfileEntry,
  scanPatch,
} from '../src/activation.js'

const profileDirs = []

/**
 * Create a throwaway profile directory and register it for cleanup.
 * @param {import('node:test').TestContext} t - Test context.
 * @returns {Promise<string>} Profile directory.
 */
async function profileFixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'dki-activation-'))
  profileDirs.push(dir)
  t.after(() => rm(dir, { recursive: true, force: true }))
  return dir
}

/**
 * Write an installed package under a profile.
 * @param {string} profile - Profile directory.
 * @param {string} name - Package name.
 * @param {any} manifest - package.json contents.
 * @param {Record<string, string>} files - Extra files relative to the package root.
 * @returns {Promise<void>} Resolves when written.
 */
async function packageFixture(profile, name, manifest, files = {}) {
  const root = join(profile, 'node_modules', name)
  await mkdir(root, { recursive: true })
  await writeFile(join(root, 'package.json'), JSON.stringify(manifest))
  for (const [file, text] of Object.entries(files)) {
    await mkdir(join(root, file, '..'), { recursive: true })
    await writeFile(join(root, file), text)
  }
}

after(async () => {
  await Promise.all(profileDirs.map((dir) => rm(dir, { recursive: true, force: true })))
})

test('a plain insert patch is replayed as rows', () => {
  const scan = scanPatch("- insert:\n    - id: 'demo'\n      name: 'demo-plugin'\n    - id: 'other'\n      name: 'other-plugin'\n")
  assert.deepEqual(scan.rows, [
    { id: 'demo', name: 'demo-plugin' },
    { id: 'other', name: 'other-plugin' },
  ])
  assert.equal(scan.blocker, null)
})

test('a patch row carrying a config block waits for a restart', () => {
  const scan = scanPatch("- insert:\n    - id: 'demo'\n      name: 'demo-plugin'\n      config:\n        level: debug\n")
  assert.deepEqual(scan.rows, [{ id: 'demo', name: 'demo-plugin' }])
  assert.equal(scan.blocker, 'patch-config')
  assert.equal(scan.key, 'config')
})

test('a patch row switching an entry waits for a restart', () => {
  assert.equal(scanPatch('- insert:\n    - id: demo\n      name: demo\n      disabled: true\n').blocker, 'patch-disabled')
  assert.equal(scanPatch('- id: demo\n  disabled: true\n').blocker, 'patch-disabled')
})

test('a top-level row targets an existing entry and waits for a restart', () => {
  const scan = scanPatch("- id: 'demo'\n  name: 'demo-plugin'\n")
  assert.equal(scan.blocker, 'patch-other')
  assert.equal(scan.key, 'id')
})

test('an id without a name is incomplete', () => {
  const scan = scanPatch("- insert:\n    - id: 'demo'\n")
  assert.equal(scan.blocker, 'patch-incomplete')
})

test('an empty or comment-only patch is empty', () => {
  assert.equal(scanPatch('').blocker, 'patch-empty')
  assert.equal(scanPatch('# nothing here\n\n').blocker, 'patch-empty')
})

test('a row with unknown keys waits for a restart instead of dropping them', () => {
  const scan = scanPatch("- insert:\n    - id: 'demo'\n      name: 'demo'\n      inject: ['other']\n")
  assert.deepEqual(scan.rows, [{ id: 'demo', name: 'demo' }])
  assert.equal(scan.blocker, 'patch-other')
  assert.equal(scan.key, 'inject')
})

test('row resolution falls back to the profile copy for unresolvable names', async (t) => {
  const profile = await profileFixture(t)
  await mkdir(join(profile, 'node_modules', 'not-resolvable'), { recursive: true })
  assert.match(resolveProfileEntry(profile, 'not-resolvable'), /node_modules\/not-resolvable\/index\.js$/)
  assert.equal(resolveProfileEntry(profile, './relative.js'), './relative.js')
})

test('activation reports a missing package and remembers it per process', async (t) => {
  const profile = await profileFixture(t)
  assert.deepEqual(await attemptActivation({}, profile, 'missing-plugin'), { kind: 'failed', reason: 'missing-package' })
  const state = activationState(profile, 'missing-plugin')
  assert.equal(state.kind, 'failed')
  assert.equal(state.reason, 'missing-package')
  await disposeActivation(profile, 'missing-plugin')
  assert.equal(activationState(profile, 'missing-plugin'), undefined)
})

test('activation reports an unreadable declared patch file', async (t) => {
  const profile = await profileFixture(t)
  await packageFixture(profile, 'broken-plugin', { name: 'broken-plugin', dsh: { bundle: { patch: './cordis.patch.yml' } } })
  assert.deepEqual(await attemptActivation({}, profile, 'broken-plugin'), {
    kind: 'failed', reason: 'patch-unreadable', detail: './cordis.patch.yml',
  })
})

test('activation defers a patch the loader alone can apply', async (t) => {
  const profile = await profileFixture(t)
  await packageFixture(
    profile,
    'config-plugin',
    { name: 'config-plugin', dsh: { bundle: { patch: './cordis.patch.yml' } } },
    { 'cordis.patch.yml': "- insert:\n    - id: 'x'\n      name: 'x'\n      config:\n        a: 1\n" },
  )
  assert.deepEqual(await attemptActivation({}, profile, 'config-plugin'), {
    kind: 'deferred', reason: 'patch-config', detail: 'config',
  })
})

test('activation is unsupported without a host context to mount into', async (t) => {
  const profile = await profileFixture(t)
  await packageFixture(
    profile,
    'plain-plugin',
    { name: 'plain-plugin', dsh: { bundle: { patch: './cordis.patch.yml' } } },
    { 'cordis.patch.yml': "- insert:\n    - id: 'plain'\n      name: 'plain-plugin'\n" },
  )
  assert.deepEqual(await attemptActivation({}, profile, 'plain-plugin'), { kind: 'unsupported', reason: 'no-context' })
})

test('an attempt drops mount files left by dead host processes', async (t) => {
  const profile = await profileFixture(t)
  const dir = join(profile, '.dk-dsh-installer')
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, 'hot-2147483646-1.yml'), "- id: dead\n  name: dead\n")
  await writeFile(join(dir, `hot-${process.pid}-1.yml`), "- id: mine\n  name: mine\n")
  await packageFixture(
    profile,
    'plain-plugin',
    { name: 'plain-plugin', dsh: { bundle: { patch: './cordis.patch.yml' } } },
    { 'cordis.patch.yml': "- insert:\n    - id: 'plain'\n      name: 'plain-plugin'\n" },
  )
  await attemptActivation({}, profile, 'plain-plugin')
  assert.deepEqual((await readdir(dir)).sort(), [`hot-${process.pid}-1.yml`])
})

test('a client-only package is mounted through a no-op shim', async (t) => {
  const profile = await profileFixture(t)
  await packageFixture(profile, 'client-plugin', { name: 'client-plugin', dsh: { client: { platform: 'web' } } })
  // The shim row exists before the mount attempt; the missing host context is
  // the only reason this stops at unsupported.
  assert.deepEqual(await attemptActivation({}, profile, 'client-plugin'), { kind: 'unsupported', reason: 'no-context' })
  await disposeActivation(profile, 'client-plugin')
})
