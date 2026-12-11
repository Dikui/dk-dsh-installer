import { mkdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { git, resolveExecutable, run } from './git.js'

const FULL_COMMIT = /^[a-f0-9]{40}$/i

/**
 * Read the commit a local branch currently points at. The working tree, index
 * and checked-out branch are never touched.
 * @param {string} repoPath - Repository root.
 * @param {string} branch - Local branch name.
 * @param {number} [timeout] - Git timeout.
 * @returns {Promise<{ ok: true, commit: string } | { ok: false, reason: string, detail: string }>} Result.
 */
export async function localBranchTip(repoPath, branch, timeout = 20000) {
  const ref = `refs/heads/${branch}`
  const result = await git(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], { cwd: repoPath, timeout })
  const commit = result.ok ? result.stdout.trim() : ''
  if (!result.ok || !FULL_COMMIT.test(commit)) {
    return {
      ok: false,
      reason: 'branch-missing',
      detail: `local branch ${branch} does not exist in ${repoPath}`,
    }
  }
  return { ok: true, commit }
}

/**
 * Read one file from a committed tree, not from the working tree.
 * @param {string} repoPath - Repository root.
 * @param {string} commit - Full commit id.
 * @param {string} path - Repository-relative path.
 * @param {number} [timeout] - Git timeout.
 * @returns {Promise<{ ok: true, content: string } | { ok: false, reason: string, detail: string }>} Result.
 */
export async function commitFile(repoPath, commit, path, timeout = 20000) {
  const result = await git(['show', `${commit}:${path}`], { cwd: repoPath, timeout })
  if (!result.ok) {
    return {
      ok: false,
      reason: 'no-manifest',
      detail: `${path} is missing from commit ${commit}`,
    }
  }
  return { ok: true, content: result.stdout }
}

/**
 * Classify a path in a commit so a missing or directory patch can be rejected
 * before anything is built.
 * @param {string} repoPath - Repository root.
 * @param {string} commit - Full commit id.
 * @param {string} path - Repository-relative path.
 * @param {number} [timeout] - Git timeout.
 * @returns {Promise<string | undefined>} `blob`, `tree` or undefined when absent.
 */
export async function commitEntryType(repoPath, commit, path, timeout = 20000) {
  const result = await git(['cat-file', '-t', `${commit}:${path}`], { cwd: repoPath, timeout })
  return result.ok ? result.stdout.trim() : undefined
}

/**
 * Extract a committed tree to a fresh directory. This reads only the object
 * database, so staged, unstaged and untracked working-tree files can never be
 * included and the developer's checkout is left untouched.
 * @param {string} repoPath - Repository root.
 * @param {string} commit - Full commit id.
 * @param {string} destination - Empty extraction directory.
 * @param {number} [timeout] - Command timeout.
 * @returns {Promise<{ ok: true, dir: string } | { ok: false, reason: string, detail: string }>} Result.
 */
export async function extractCommit(repoPath, commit, destination, timeout = 60000) {
  await mkdir(destination, { recursive: true, mode: 0o700 })
  const archive = join(destination, '.dk-dsh-snapshot.tar')
  const archived = await git(['archive', '--format=tar', `--output=${archive}`, commit], {
    cwd: repoPath,
    timeout,
  })
  if (!archived.ok) {
    await rm(archive, { force: true }).catch(() => {})
    return {
      ok: false,
      reason: archived.timedOut ? 'timeout' : 'pack-failed',
      detail: archived.stderr || archived.message || 'git archive failed',
    }
  }
  const tar = await resolveExecutable('tar')
  if (tar === null) {
    await rm(archive, { force: true }).catch(() => {})
    return { ok: false, reason: 'pack-failed', detail: 'tar is not available' }
  }
  const extracted = await run(tar, ['-xf', archive, '-C', destination], { timeout })
  await rm(archive, { force: true }).catch(() => {})
  if (!extracted.ok) {
    return {
      ok: false,
      reason: extracted.timedOut ? 'timeout' : 'pack-failed',
      detail: extracted.stderr || extracted.message || 'tar extraction failed',
    }
  }
  return { ok: true, dir: destination }
}
