import test from 'node:test'
import assert from 'node:assert/strict'
import { homedir } from 'node:os'
import { cloneDirectoryName, expandHome, sameRemote } from '../src/git.js'
import {
  DEFAULT_SETTINGS,
  archiveDirectoryName,
  isInside,
  isStatus,
  normalizeRegistry,
  normalizeRepo,
  normalizeSettings,
  repoFlags,
  shortCommit,
  statusOf,
} from '../src/model.js'

test('normalizeSettings keeps defaults and clamps values', () => {
  const settings = normalizeSettings({})
  assert.deepEqual(settings, { ...DEFAULT_SETTINGS })
  assert.notEqual(settings.scanRoots, DEFAULT_SETTINGS.scanRoots)

  const clamped = normalizeSettings({
    archiveRoot: '/tmp/archive',
    checkoutRoot: '/tmp/clones',
    scanRoots: ['/tmp/one', ' ', ''],
    gitTimeoutMs: 5,
    commandTimeoutMs: 10 ** 9,
    defaultBuildCommand: '  pnpm build  ',
    autoCheckMinutes: 5000,
  })
  assert.equal(clamped.archiveRoot, '/tmp/archive')
  assert.equal(clamped.checkoutRoot, '/tmp/clones')
  assert.deepEqual(clamped.scanRoots, ['/tmp/one'])
  assert.equal(clamped.gitTimeoutMs, DEFAULT_SETTINGS.gitTimeoutMs)
  assert.equal(clamped.commandTimeoutMs, DEFAULT_SETTINGS.commandTimeoutMs)
  assert.equal(clamped.defaultBuildCommand, 'pnpm build')
  assert.equal(clamped.autoCheckMinutes, DEFAULT_SETTINGS.autoCheckMinutes)
})

test('normalizeRegistry drops unusable entries and duplicates', () => {
  const registry = normalizeRegistry({
    version: 1,
    settings: { archiveRoot: '~/archive' },
    repos: [
      { id: 'a', packageName: 'pkg-a', name: 'A', path: '/tmp/a', url: 'https://example.com/a.git' },
      { id: 'a', packageName: 'pkg-b' },
      { id: 'b', packageName: 'pkg-a' },
      { id: 'c' },
      { id: 'd', packageName: 'pkg-d', url: 'git@github.com:o/d.git', branch: 'dev' },
    ],
  })
  assert.equal(registry.version, 2)
  assert.equal(registry.repos.length, 2)
  assert.equal(registry.settings.archiveRoot, '~/archive')
  assert.equal(registry.repos[0].branch, 'main')
  assert.equal(registry.repos[0].url, 'https://example.com/a.git')
  assert.equal('path' in registry.repos[0], false)
  assert.equal(registry.repos[1].packageName, 'pkg-d')
  assert.equal(registry.repos[1].branch, 'dev')
})

test('normalizeRepo keeps legacy entries but no longer stores a checkout path', () => {
  const repo = normalizeRepo({ id: 'x', packageName: 'pkg-x', path: '/tmp/x', lastInstall: { at: new Date().toISOString(), version: '1.0.0', worktreeHash: 'abc' } })
  assert.equal(repo.url, undefined)
  assert.equal(repo.branch, 'main')
  assert.equal('path' in repo, false)
  assert.deepEqual(Object.keys(repo.lastInstall).sort(), ['at', 'version'])
  assert.equal(normalizeRepo({ id: 'x' }), null)
})

test('normalizeRepo distinguishes legacy, local git, and tarball entries', () => {
  // Legacy entries carry only a URL: they stay remote and are not migrated.
  const legacy = normalizeRepo({ id: 'a', packageName: 'pkg-a', url: 'https://example.com/a.git' })
  assert.equal(legacy.source, 'git')
  assert.equal(legacy.url, 'https://example.com/a.git')
  assert.equal(legacy.branch, 'main')
  assert.equal('path' in legacy, false)

  const local = normalizeRepo({ id: 'b', packageName: 'pkg-b', source: 'local-git', path: '/tmp/pkg-b' })
  assert.equal(local.source, 'local-git')
  assert.equal(local.path, '/tmp/pkg-b')
  assert.equal('url' in local, false)
  assert.equal('branch' in local, false)

  const tarball = normalizeRepo({ id: 'c', packageName: 'pkg-c', source: 'tgz', path: '/tmp/pkg-c.tgz' })
  assert.equal(tarball.source, 'tgz')
  assert.equal(tarball.path, '/tmp/pkg-c.tgz')

  // An unknown source falls back to the remote pipeline and drops a stray path.
  const invalid = normalizeRepo({ id: 'd', packageName: 'pkg-d', source: 'workspace', path: '/tmp/pkg-d' })
  assert.equal(invalid.source, 'git')
  assert.equal('path' in invalid, false)
  assert.equal(normalizeRepo({ id: 'e', packageName: 'pkg-e', source: 'local-git' }).path, undefined)
})

test('normalizeRepo keeps local check facts and install provenance', () => {
  const repo = normalizeRepo({
    id: 'x', packageName: 'pkg-x', source: 'tgz', path: '/tmp/x.tgz',
    lastCheck: { at: '2026-01-02T03:04:05.000Z', dirty: true, hasUpdate: false },
    lastInstall: { at: '2026-01-02T03:04:05.000Z', version: '1.0.0', digest: 'abc', dirty: true },
  })
  assert.equal(repo.lastCheck.dirty, true)
  assert.equal(repo.lastInstall.digest, 'abc')
  assert.equal(repo.lastInstall.dirty, true)

  const local = normalizeRepo({ id: 'y', packageName: 'pkg-y', source: 'local-git', path: '/tmp/y' })
  assert.equal(local.source, 'local-git')
  assert.equal(local.lastCheck, undefined)
})

test('statusOf reports the remote model states', () => {
  assert.equal(statusOf({}), 'not-installed')
  assert.equal(statusOf({ installed: true }), 'current')
  assert.equal(statusOf({ installed: true, updateAvailable: true }), 'update-available')
  assert.equal(statusOf({ installed: true, missing: true }), 'missing')
  assert.equal(statusOf({ error: true, installed: true, updateAvailable: true }), 'error')
  assert.equal(isStatus('update-available'), true)
  assert.equal(isStatus('dirty'), false)
})

test('repoFlags allows installing a missing clone but not an error', () => {
  assert.deepEqual(repoFlags({ installed: false }), { hasUpdate: false, needsInstall: true, canInstall: true })
  assert.deepEqual(repoFlags({ installed: true, updateAvailable: true }), { hasUpdate: true, needsInstall: true, canInstall: true })
  assert.deepEqual(repoFlags({ installed: true }), { hasUpdate: false, needsInstall: false, canInstall: true })
  assert.equal(repoFlags({ installed: true, error: true }).canInstall, false)
  assert.equal(repoFlags({ installed: false, missing: true }).canInstall, true)
})

test('archiveDirectoryName is stable for a given clock', () => {
  const date = new Date(2026, 0, 2, 3, 4, 5)
  assert.equal(archiveDirectoryName('@scope/pkg', date), 'scope-pkg-20260102-030405')
  assert.equal(archiveDirectoryName('weird name!', date), 'weird-name-20260102-030405')
  assert.equal(shortCommit('abcdef1234567890'), 'abcdef12')
  assert.equal(shortCommit(undefined), '')
})

test('isInside recognises nested paths but not siblings', () => {
  assert.equal(isInside('/tmp/a', '/tmp/a'), true)
  assert.equal(isInside('/tmp/a', '/tmp/a/b/c'), true)
  assert.equal(isInside('/tmp/a', '/tmp/ab'), false)
})

test('cloneDirectoryName and sameRemote normalise git addresses', () => {
  assert.equal(cloneDirectoryName('https://github.com/Dikui/foo.git'), 'foo')
  assert.equal(cloneDirectoryName('git@github.com:Dikui/foo.git'), 'foo')
  assert.equal(sameRemote('https://GitHub.com/o/r.git', 'https://github.com/o/r'), true)
  assert.equal(sameRemote('git+https://github.com/o/r.git', 'https://github.com/o/r/'), true)
  assert.equal(sameRemote('https://github.com/o/r', 'https://github.com/o/other'), false)
  assert.equal(sameRemote(undefined, 'https://github.com/o/r'), false)
  assert.equal(expandHome('~/plugins').startsWith(homedir()), true)
})
