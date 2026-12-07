import { execFile } from 'node:child_process'
import { access, mkdir, readdir, readFile, stat } from 'node:fs/promises'
import { constants as fsConstants } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { worktreeHash } from './model.js'

const execFileAsync = promisify(execFile)
const MAX_BUFFER = 8 * 1024 * 1024
const COMMON_DIRECTORIES = ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin']
const commandCache = new Map()

/**
 * Expand a leading `~` without touching the rest of the path.
 * @param {string} value - Raw path.
 * @returns {string} Expanded path.
 */
export function expandHome(value) {
  if (value === '~') return homedir()
  if (value.startsWith('~/')) return join(homedir(), value.slice(2))
  return value
}

/** @param {string} candidate @returns {Promise<boolean>} Whether the file is executable. */
async function executable(candidate) {
  try {
    await access(candidate, fsConstants.X_OK)
    return true
  } catch {
    return false
  }
}

/**
 * Locate a command, including Homebrew and /usr/local paths that a
 * Finder-launched Desktop app may not have on PATH.
 * @param {string} name - Command name such as `git` or `npm`.
 * @returns {Promise<string | null>} Absolute path.
 */
export async function resolveExecutable(name) {
  if (commandCache.has(name)) return commandCache.get(name)
  const pending = (async () => {
    if (name.includes('/')) return (await executable(name)) ? name : null
    const pathDirectories = (process.env.PATH ?? '').split(':').filter(Boolean)
    for (const directory of [...pathDirectories, ...COMMON_DIRECTORIES]) {
      const candidate = join(directory, name)
      if (await executable(candidate)) return candidate
    }
    const shell = process.env.SHELL ?? '/bin/zsh'
    try {
      const { stdout } = await execFileAsync(shell, ['-lc', `command -v ${name}`], {
        timeout: 5000,
        maxBuffer: 64 * 1024,
      })
      const found = stdout.trim().split('\n').at(-1)?.trim()
      return found !== undefined && found.length > 0 && (await executable(found)) ? found : null
    } catch {
      return null
    }
  })()
  commandCache.set(name, pending)
  return pending
}

/** @returns {Promise<string>} PATH that includes the resolved npm directory. */
async function commandPath() {
  const parts = (process.env.PATH ?? '').split(':').filter(Boolean)
  const npm = await resolveExecutable('npm')
  for (const directory of [...(npm === null ? [] : [dirname(npm)]), ...COMMON_DIRECTORIES]) {
    if (!parts.includes(directory)) parts.push(directory)
  }
  return parts.join(':')
}

/**
 * Run a command and capture its result instead of throwing.
 * @param {string} file - Executable path.
 * @param {string[]} args - Arguments.
 * @param {{ cwd?: string, timeout?: number, env?: Record<string, string> }} [options] - Execution options.
 * @returns {Promise<{ ok: boolean, stdout: string, stderr: string, code?: number | string | null, timedOut?: boolean, message?: string }>} Result.
 */
export async function run(file, args, options = {}) {
  try {
    const { stdout, stderr } = await execFileAsync(file, args, {
      cwd: options.cwd,
      timeout: options.timeout ?? 20000,
      maxBuffer: MAX_BUFFER,
      env: { ...process.env, PATH: await commandPath(), ...options.env },
      encoding: 'utf8',
    })
    return { ok: true, stdout, stderr }
  } catch (error) {
    const timedOut = error?.killed === true || error?.signal === 'SIGTERM'
    return {
      ok: false,
      stdout: typeof error?.stdout === 'string' ? error.stdout : '',
      stderr: typeof error?.stderr === 'string' ? error.stderr : '',
      code: error?.code ?? null,
      timedOut,
      message: error instanceof Error ? error.message : String(error),
    }
  }
}

/**
 * Run git, reporting a missing executable distinctly.
 * @param {string[]} args - Git arguments.
 * @param {{ cwd?: string, timeout?: number }} [options] - Options.
 * @returns {Promise<ReturnType<typeof run> & { reason?: string }>} Result.
 */
export async function git(args, options = {}) {
  const executablePath = await resolveExecutable('git')
  if (executablePath === null) return { ok: false, stdout: '', stderr: '', reason: 'git-unavailable' }
  const result = await run(executablePath, args, {
    ...options,
    env: { GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0' },
  })
  return result
}

/**
 * Run a user-configured build command through `/bin/sh`.
 * @param {string} command - Shell command.
 * @param {{ cwd: string, timeout: number }} options - Execution options.
 * @returns {Promise<ReturnType<typeof run>>} Result.
 */
export async function shell(command, options) {
  return run('/bin/sh', ['-c', command], options)
}

/**
 * Read a JSON file.
 * @param {string} path - File path.
 * @returns {Promise<{ ok: true, value: any } | { ok: false, reason: string, message?: string }>} Result.
 */
export async function readJson(path) {
  try {
    return { ok: true, value: JSON.parse(await readFile(path, 'utf8')) }
  } catch (error) {
    return {
      ok: false,
      reason: error?.code === 'ENOENT' ? 'no-manifest' : 'invalid-json',
      message: error instanceof Error ? error.message : String(error),
    }
  }
}

/**
 * Inspect a checkout: git root, branch, dirty state, upstream counts, and a
 * content hash that includes tracked modifications.
 * @param {string} repoPath - Checkout directory.
 * @param {number} timeout - Git timeout.
 * @returns {Promise<Record<string, any>>} Facts or an error.
 */
export async function gitInfo(repoPath, timeout = 20000) {
  try {
    const info = await stat(repoPath)
    if (!info.isDirectory()) return { ok: false, reason: 'not-directory' }
  } catch {
    return { ok: false, reason: 'missing-path' }
  }

  const root = await git(['rev-parse', '--show-toplevel'], { cwd: repoPath, timeout })
  if (!root.ok) return { ok: false, reason: 'not-git', detail: root.stderr || root.message }
  const toplevel = resolve(root.stdout.trim())
  if (toplevel !== resolve(repoPath)) return { ok: false, reason: 'not-git', detail: 'package.json must be at the repository root' }

  const head = await git(['rev-parse', 'HEAD'], { cwd: repoPath, timeout })
  const branch = await git(['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: repoPath, timeout })
  const status = await git(['status', '--porcelain=v1', '-uno'], { cwd: repoPath, timeout })
  const diff = await git(['diff', 'HEAD', '--'], { cwd: repoPath, timeout })
  const remote = await git(['remote', 'get-url', 'origin'], { cwd: repoPath, timeout })
  const upstream = await git(['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}'], { cwd: repoPath, timeout })

  let ahead = 0
  let behind = 0
  let upstreamName
  if (upstream.ok) {
    upstreamName = upstream.stdout.trim()
    const counts = await git(['rev-list', '--left-right', '--count', 'HEAD...@{u}'], { cwd: repoPath, timeout })
    if (counts.ok) {
      const [left, right] = counts.stdout.trim().split(/\s+/).map(Number)
      ahead = Number.isInteger(left) ? left : 0
      behind = Number.isInteger(right) ? right : 0
    }
  }

  const statusText = status.ok ? status.stdout : ''
  const dirty = statusText.trim().length > 0
  const commit = head.ok ? head.stdout.trim() : ''
  return {
    ok: true,
    toplevel,
    commit,
    branch: branch.ok ? branch.stdout.trim() : '',
    dirty,
    dirtyCount: dirty ? statusText.trim().split('\n').length : 0,
    status: statusText,
    ahead,
    behind,
    upstream: upstreamName,
    remote: remote.ok ? remote.stdout.trim() : '',
    worktreeHash: worktreeHash({ commit, status: statusText, diff: diff.ok ? diff.stdout : '' }),
    diffTruncated: !diff.ok,
  }
}

/**
 * Fetch all remotes without changing the worktree.
 * @param {string} repoPath - Checkout directory.
 * @param {number} timeout - Git timeout.
 * @returns {Promise<ReturnType<typeof run>>} Result.
 */
export async function fetchRepo(repoPath, timeout) {
  return git(['fetch', '--prune', '--quiet'], { cwd: repoPath, timeout })
}

/**
 * Fast-forward pull only.
 * @param {string} repoPath - Checkout directory.
 * @param {number} timeout - Git timeout.
 * @returns {Promise<ReturnType<typeof run>>} Result.
 */
export async function pullRepo(repoPath, timeout) {
  return git(['pull', '--ff-only', '--quiet'], { cwd: repoPath, timeout })
}

/**
 * Clone a repository into a new directory.
 * @param {string} url - Git URL.
 * @param {string} destination - Empty destination.
 * @param {number} timeout - Git timeout.
 * @returns {Promise<ReturnType<typeof run>>} Result.
 */
export async function cloneRepo(url, destination, timeout) {
  return git(['clone', '--quiet', url, destination], { timeout })
}

/**
 * Derive a safe clone directory from a git URL.
 * @param {string} url - Git URL or scp-style address.
 * @returns {string} Directory name.
 */
export function cloneDirectoryName(url) {
  let value = String(url).trim().replace(/\.git$/i, '').replace(/[/\\]+$/, '')
  const scp = /^[^/]+@[^:]+:(.+)$/.exec(value)
  if (scp !== null) value = scp[1]
  let name = basename(value)
  try {
    name = decodeURIComponent(name)
  } catch {
    // Keep the raw basename when it is not valid percent-encoding.
  }
  name = name.replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^[.-]+|[.-]+$/g, '')
  return name.length > 0 && name !== '.' && name !== '..' ? name : 'plugin-repo'
}

/**
 * Read package.json from an npm tarball.
 * @param {string} tarball - Tarball path.
 * @param {number} timeout - Command timeout.
 * @returns {Promise<{ ok: true, manifest: any } | { ok: false, reason: string, detail?: string }>} Result.
 */
export async function readTarballManifest(tarball, timeout) {
  const tar = await resolveExecutable('tar')
  if (tar === null) return { ok: false, reason: 'pack-failed', detail: 'tar is not available' }
  const result = await run(tar, ['-xOf', tarball, 'package/package.json'], { timeout })
  if (!result.ok) return { ok: false, reason: 'pack-failed', detail: result.stderr || result.message }
  try {
    return { ok: true, manifest: JSON.parse(result.stdout) }
  } catch (error) {
    return { ok: false, reason: 'manifest-mismatch', detail: error instanceof Error ? error.message : String(error) }
  }
}

/**
 * Whether an npm tarball includes a file, expressed relative to the package root.
 * @param {string} tarball - Tarball path.
 * @param {string} relativePath - File path inside the package.
 * @param {number} timeout - Command timeout.
 * @returns {Promise<{ ok: true, contains: boolean } | { ok: false, reason: string, detail?: string }>} Result.
 */
export async function tarballContains(tarball, relativePath, timeout) {
  const tar = await resolveExecutable('tar')
  if (tar === null) return { ok: false, reason: 'pack-failed', detail: 'tar is not available' }
  const result = await run(tar, ['-tzf', tarball], { timeout })
  if (!result.ok) return { ok: false, reason: 'pack-failed', detail: result.stderr || result.message }
  const normalized = String(relativePath).replace(/^\.\//, '').replace(/\\/g, '/')
  const wanted = `package/${normalized}`
  const entries = result.stdout.split('\n').map((entry) => entry.trim()).filter(Boolean)
  return { ok: true, contains: entries.includes(wanted) || entries.some((entry) => entry.endsWith(`/${normalized}`)) }
}

/**
 * Build (optional) and pack a checkout into a new archive directory.
 * @param {{ path: string, buildCommand?: string }} repo - Registered repository.
 * @param {{ commandTimeoutMs: number, defaultBuildCommand?: string }} settings - Settings.
 * @param {{ archiveRoot: string, directoryName: string }} target - Destination.
 * @returns {Promise<Record<string, any>>} Pack result.
 */
export async function packRepo(repo, settings, target) {
  const archiveDir = join(target.archiveRoot, target.directoryName)
  await mkdir(archiveDir, { recursive: true, mode: 0o700 })
  const buildCommand = typeof repo.buildCommand === 'string' && repo.buildCommand.trim().length > 0
    ? repo.buildCommand.trim()
    : (settings.defaultBuildCommand ?? '').trim()

  let buildOutput = ''
  if (buildCommand.length > 0) {
    const built = await shell(buildCommand, { cwd: repo.path, timeout: settings.commandTimeoutMs })
    buildOutput = `${built.stdout}\n${built.stderr}`.trim()
    if (!built.ok) {
      return {
        ok: false,
        reason: built.timedOut ? 'timeout' : 'build-failed',
        detail: buildOutput || built.message,
        archiveDir,
      }
    }
  }

  const npm = await resolveExecutable('npm')
  if (npm === null) return { ok: false, reason: 'npm-unavailable', archiveDir }
  const args = ['pack', '--pack-destination', archiveDir]
  if (buildCommand.length > 0) args.push('--ignore-scripts')
  const packed = await run(npm, args, {
    cwd: repo.path,
    timeout: settings.commandTimeoutMs,
    env: { npm_config_color: 'false' },
  })
  const output = `${packed.stdout}\n${packed.stderr}`.trim()
  if (!packed.ok) {
    return {
      ok: false,
      reason: packed.timedOut ? 'timeout' : 'pack-failed',
      detail: output || packed.message,
      archiveDir,
    }
  }

  let names
  try {
    names = await readdir(archiveDir)
  } catch (error) {
    return { ok: false, reason: 'pack-failed', detail: error instanceof Error ? error.message : String(error), archiveDir }
  }
  const tarballs = names.filter((name) => name.endsWith('.tgz'))
  if (tarballs.length !== 1) {
    return {
      ok: false,
      reason: 'pack-failed',
      detail: `expected one tarball, found ${tarballs.length}`,
      archiveDir,
    }
  }
  const tarball = join(archiveDir, tarballs[0])
  const manifest = await readTarballManifest(tarball, settings.commandTimeoutMs)
  if (!manifest.ok) return { ...manifest, archiveDir, tarball }
  return { ok: true, archiveDir, tarball, manifest: manifest.manifest, buildOutput, output }
}
