import test from 'node:test'
import assert from 'node:assert/strict'
import {
  DEFAULT_SETTINGS,
  archiveDirectoryName,
  isInside,
  normalizeRegistry,
  normalizeSettings,
  parseAheadBehind,
  repoFlags,
  statusOf,
  worktreeHash,
} from '../src/model.js'
import { cloneDirectoryName, expandHome } from '../src/git.js'

test('normalizeSettings fills defaults and clamps timeouts', () => {
  const settings = normalizeSettings({
    archiveRoot: '~/tarballs',
    scanRoots: ['~/Project', '  ', '~/Documents/deepseek-harness'],
    gitTimeoutMs: 5,
    commandTimeoutMs: 9_999_999,
    defaultBuildCommand: '  pnpm build  ',
    autoCheckMinutes: 5,
  })
  assert.equal(settings.archiveRoot, '~/tarballs')
  assert.equal(settings.checkoutRoot, DEFAULT_SETTINGS.checkoutRoot)
  assert.deepEqual(settings.scanRoots, ['~/Project', '~/Documents/deepseek-harness'])
  assert.equal(settings.gitTimeoutMs, DEFAULT_SETTINGS.gitTimeoutMs)
  assert.equal(settings.commandTimeoutMs, DEFAULT_SETTINGS.commandTimeoutMs)
  assert.equal(settings.defaultBuildCommand, 'pnpm build')
  assert.equal(settings.autoCheckMinutes, 5)
})

test('normalizeSettings limits auto-check minutes and allows disabling', () => {
  assert.equal(normalizeSettings({}).autoCheckMinutes, 10)
  assert.equal(normalizeSettings({ autoCheckMinutes: 0 }).autoCheckMinutes, 0)
  assert.equal(normalizeSettings({ autoCheckMinutes: 45 }).autoCheckMinutes, 45)
  assert.equal(normalizeSettings({ autoCheckMinutes: '15' }).autoCheckMinutes, 15)
  assert.equal(normalizeSettings({ autoCheckMinutes: -1 }).autoCheckMinutes, 10)
  assert.equal(normalizeSettings({ autoCheckMinutes: 5000 }).autoCheckMinutes, 10)
  assert.equal(normalizeSettings({ autoCheckMinutes: Number.NaN }).autoCheckMinutes, 10)
})

test('normalizeRegistry drops invalid and duplicate entries', () => {
  const state = normalizeRegistry({
    settings: {},
    repos: [
      { id: 'a', packageName: 'one', path: '/tmp/one' },
      { id: 'b', packageName: 'one', path: '/tmp/two' },
      { id: 'c', packageName: 'two' },
      { id: 'd', packageName: 'three', path: '/tmp/three', lastInstall: { at: 'not-a-date', version: '1.0.0' } },
    ],
  })
  assert.equal(state.version, 1)
  assert.deepEqual(state.repos.map((repo) => repo.packageName), ['one', 'three'])
  assert.equal(state.repos[0].path, '/tmp/one')
  assert.equal(state.repos[1].lastInstall, undefined)
})

test('statusOf uses the most actionable state first', () => {
  assert.equal(statusOf({ installed: true, ahead: 0, behind: 0 }), 'current')
  assert.equal(statusOf({ installed: true, behind: 2 }), 'remote-ahead')
  assert.equal(statusOf({ installed: true, ahead: 1, behind: 2 }), 'diverged')
  assert.equal(statusOf({ installed: true, dirty: true }), 'dirty')
  assert.equal(statusOf({ installed: true, sourceChanged: true }), 'local-changes')
  assert.equal(statusOf({ installed: false }), 'not-installed')
  assert.equal(statusOf({ missing: true }), 'missing')
  assert.equal(statusOf({ error: true, installed: true }), 'error')
})

test('repoFlags separates update, install, and pull', () => {
  assert.deepEqual(repoFlags({ installed: true, behind: 2, dirty: false }), {
    hasUpdate: true,
    needsInstall: false,
    canPull: true,
    canInstall: true,
  })
  assert.deepEqual(repoFlags({ installed: true, behind: 2, dirty: true }), {
    hasUpdate: true,
    needsInstall: true,
    canPull: false,
    canInstall: true,
  })
  assert.equal(repoFlags({ installed: false }).needsInstall, true)
  assert.equal(repoFlags({ missing: true }).canInstall, false)
})

test('parseAheadBehind reads left/right counts', () => {
  assert.deepEqual(parseAheadBehind('2\t3\n'), { ahead: 2, behind: 3 })
  assert.deepEqual(parseAheadBehind('0 0'), { ahead: 0, behind: 0 })
  assert.equal(parseAheadBehind('not counts'), null)
})

test('worktreeHash changes with commit and dirty content', () => {
  const base = { commit: 'abc', status: '', diff: '' }
  assert.equal(worktreeHash(base), worktreeHash({ ...base }))
  assert.notEqual(worktreeHash(base), worktreeHash({ ...base, commit: 'def' }))
  assert.notEqual(worktreeHash(base), worktreeHash({ ...base, status: ' M package.json' }))
  assert.notEqual(worktreeHash(base), worktreeHash({ ...base, diff: '+change' }))
})

test('archiveDirectoryName is filesystem-safe and timestamped', () => {
  const name = archiveDirectoryName('@scope/my plugin', new Date(2026, 0, 2, 3, 4, 5))
  assert.equal(name, 'scope-my-plugin-20260102-030405')
  assert.match(name, /^[a-zA-Z0-9._-]+$/)
})

test('isInside accepts the root and descendants only', () => {
  assert.equal(isInside('/tmp/repo', '/tmp/repo'), true)
  assert.equal(isInside('/tmp/repo', '/tmp/repo/src/file.js'), true)
  assert.equal(isInside('/tmp/repo', '/tmp/repo-other'), false)
  assert.equal(isInside('/tmp/repo', '/tmp'), false)
})

test('cloneDirectoryName handles HTTPS and scp-style URLs', () => {
  assert.equal(cloneDirectoryName('https://github.com/owner/my-plugin.git'), 'my-plugin')
  assert.equal(cloneDirectoryName('git@github.com:owner/My Plugin.git'), 'My-Plugin')
  assert.equal(cloneDirectoryName('https://example.com/owner/repo/'), 'repo')
})

test('expandHome only expands a leading home segment', () => {
  assert.equal(expandHome('~/Project/plugin'), `${process.env.HOME}/Project/plugin`)
  assert.equal(expandHome('/tmp/~/not-home'), '/tmp/~/not-home')
})
