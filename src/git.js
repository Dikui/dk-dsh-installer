import { createHash } from 'node:crypto'
import { isIP } from 'node:net'
import { execFile } from 'node:child_process'
import { createReadStream } from 'node:fs'
import { access, mkdir, readdir, readFile, realpath, stat } from 'node:fs/promises'
import { constants as fsConstants } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { promisify } from 'node:util'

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

/**
 * Environment overrides for the git/npm processes this installer starts.
 *
 * The overrides are passed to a single child process (or one build shell) and
 * never written to git config or the DSH process environment. When no CA file,
 * proxy or skip flag is configured this is an empty object, so child processes
 * keep inheriting the normal system trust store.
 * @param {Record<string, any>} [settings] - Installer settings.
 * @returns {Record<string, string>} Child-only environment overrides.
 */
export function transportEnvironment(settings = {}) {
  const source = settings !== null && typeof settings === 'object' ? settings : {}
  const env = {}
  const caFile = typeof source.gitCaFile === 'string' && source.gitCaFile.trim().length > 0
    ? expandHome(source.gitCaFile.trim())
    : undefined
  const proxy = typeof source.httpsProxy === 'string' && source.httpsProxy.trim().length > 0
    ? source.httpsProxy.trim()
    : undefined
  if (caFile !== undefined) {
    env.GIT_SSL_CAINFO = caFile
    env.NODE_EXTRA_CA_CERTS = caFile
    env.npm_config_cafile = caFile
  }
  if (source.skipTlsVerify === true) {
    env.GIT_SSL_NO_VERIFY = '1'
    env.NODE_TLS_REJECT_UNAUTHORIZED = '0'
    env.npm_config_strict_ssl = 'false'
  }
  if (proxy !== undefined) {
    // Git uses libcurl, which reads the lowercase/uppercase proxy variables;
    // npm and pnpm also read their npm_config_* equivalents.
    env.HTTPS_PROXY = proxy
    env.https_proxy = proxy
    env.HTTP_PROXY = proxy
    env.http_proxy = proxy
    env.npm_config_proxy = proxy
    env.npm_config_https_proxy = proxy
  }
  return env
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
 * @param {{ cwd?: string, timeout?: number, env?: Record<string, string>, transport?: Record<string, any> }} [options] - Options.
 * @returns {Promise<ReturnType<typeof run> & { reason?: string }>} Result.
 */
export async function git(args, options = {}) {
  const executablePath = await resolveExecutable('git')
  if (executablePath === null) return { ok: false, stdout: '', stderr: '', reason: 'git-unavailable' }
  const result = await run(executablePath, args, {
    ...options,
    env: {
      GIT_TERMINAL_PROMPT: '0',
      GIT_OPTIONAL_LOCKS: '0',
      // An SSH remote must fail fast instead of waiting for a passphrase prompt.
      ...(process.env.GIT_SSH_COMMAND === undefined || process.env.GIT_SSH_COMMAND.length === 0
        ? { GIT_SSH_COMMAND: 'ssh -o BatchMode=yes -o ConnectTimeout=15' }
        : {}),
      // CA/proxy/skip-verify settings are scoped to this child process only.
      ...(options.transport === undefined ? {} : transportEnvironment(options.transport)),
      ...options.env,
    },
  })
  return result
}

/**
 * Run a user-configured build command through `/bin/sh`.
 * @param {string} command - Shell command.
 * @param {{ cwd: string, timeout: number, env?: Record<string, string> }} options - Execution options.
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
 * Compare two directories after resolving symlinks (macOS reports /private/...).
 * @param {string} a - First directory.
 * @param {string} b - Second directory.
 * @returns {Promise<boolean>} Whether both name the same directory.
 */
async function sameDirectory(a, b) {
  try {
    return (await realpath(a)) === (await realpath(b))
  } catch {
    return resolve(a) === resolve(b)
  }
}

/**
 * Inspect a checkout: repository root, HEAD, branch, origin URL, and the fetched
 * tip of `origin/<branch>` when a branch is named.
 * @param {string} repoPath - Clone directory.
 * @param {number} timeout - Git timeout.
 * @param {string} [branch] - Remote branch to read the fetched tip of.
 * @param {Record<string, any>} [transport] - Child-only transport settings.
 * @returns {Promise<Record<string, any>>} Facts or an error.
 */
export async function checkoutInfo(repoPath, timeout = 20000, branch, transport) {
  try {
    const info = await stat(repoPath)
    if (!info.isDirectory()) return { ok: false, reason: 'not-directory', detail: repoPath }
  } catch {
    return { ok: false, reason: 'missing-path', detail: repoPath }
  }

  const [root, head, ref, remote] = await Promise.all([
    git(['rev-parse', '--show-toplevel'], { cwd: repoPath, timeout, transport }),
    git(['rev-parse', 'HEAD'], { cwd: repoPath, timeout, transport }),
    git(['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: repoPath, timeout, transport }),
    git(['remote', 'get-url', 'origin'], { cwd: repoPath, timeout, transport }),
  ])
  if (!root.ok || !head.ok) {
    return { ok: false, reason: 'not-git', detail: root.stderr || head.stderr || root.message }
  }
  const toplevel = resolve(root.stdout.trim())
  if (!(await sameDirectory(toplevel, repoPath))) {
    return { ok: false, reason: 'not-git', detail: 'the package must be at the repository root' }
  }

  let remoteCommit
  if (typeof branch === 'string' && branch.length > 0) {
    const tip = await git(['rev-parse', '--verify', '--quiet', `refs/remotes/origin/${branch}`], { cwd: repoPath, timeout, transport })
    if (tip.ok) remoteCommit = tip.stdout.trim()
  }

  return {
    ok: true,
    toplevel,
    commit: head.stdout.trim(),
    branch: ref.ok ? ref.stdout.trim() : '',
    remote: remote.ok ? remote.stdout.trim() : '',
    ...(remoteCommit === undefined ? {} : { remoteCommit }),
  }
}

/**
 * Read whether the checkout has uncommitted or untracked changes. Local sources
 * install the current worktree, so this fact is reported instead of blocking.
 * @param {string} repoPath - Repository root.
 * @param {number} timeout - Git timeout.
 * @returns {Promise<{ ok: true, dirty: boolean } | { ok: false, reason: string, detail?: string }>} Result.
 */
export async function workingTreeDirty(repoPath, timeout = 20000) {
  const result = await git(['status', '--porcelain', '--untracked-files=normal'], { cwd: repoPath, timeout })
  if (!result.ok) return { ok: false, reason: 'not-git', detail: result.stderr || result.message }
  return { ok: true, dirty: result.stdout.split(/\r?\n/).some((line) => line.trim().length > 0) }
}

/**
 * Content digest of a tarball. Two archives are the same source only when both
 * bytes match, which is what a local .tgz registration compares on check.
 * @param {string} path - Tarball path.
 * @returns {Promise<{ ok: true, digest: string } | { ok: false, reason: string, detail?: string }>} Result.
 */
export async function fileDigest(path) {
  try {
    const hash = createHash('sha256')
    await new Promise((resolveStream, rejectStream) => {
      const stream = createReadStream(path)
      stream.on('data', (chunk) => hash.update(chunk))
      stream.once('error', rejectStream)
      stream.once('end', resolveStream)
    })
    return { ok: true, digest: hash.digest('hex') }
  } catch (error) {
    return {
      ok: false,
      reason: error?.code === 'ENOENT' ? 'missing-path' : 'read-failed',
      detail: error instanceof Error ? error.message : String(error),
    }
  }
}

// Only network operations receive these command-scoped options. Reset Git's
// multi-valued resolve list for this host before overriding old clone pins.
export function githubOptions(url, transport) {
  if (!/^https:\/\/github\.com(?::443)?\//i.test(url)) return []
  const ip = transport?.githubIp
  if (!isIP(ip)) return []
  const key = 'http.https://github.com/.curloptResolve'
  return ['-c', `${key}=`, '-c', `${key}=github.com:443:${isIP(ip) === 6 ? `[${ip}]` : ip}`]
}

/**
 * Update `origin/<branch>` from the remote without touching the worktree.
 * @param {string} repoPath - Clone directory.
 * @param {string} branch - Remote branch.
 * @param {number} timeout - Git timeout.
 * @param {Record<string, any>} [transport] - Child-only transport settings.
 * @param {string} [url] - Registered remote URL for host matching.
 * @returns {Promise<ReturnType<typeof run>>} Result.
 */
export async function fetchBranch(repoPath, branch, timeout, transport, url) {
  return git([...githubOptions(url, transport), 'fetch', '--quiet', '--prune', 'origin', `+refs/heads/${branch}:refs/remotes/origin/${branch}`], {
    cwd: repoPath,
    timeout,
    transport,
  })
}

/**
 * Move a managed clone to the fetched tip of a remote branch, discarding
 * whatever a previous build left behind in its worktree.
 * @param {string} repoPath - Clone directory.
 * @param {string} branch - Remote branch.
 * @param {number} timeout - Git timeout.
 * @param {Record<string, any>} [transport] - Child-only transport settings.
 * @returns {Promise<ReturnType<typeof run>>} Result.
 */
export async function checkoutRemote(repoPath, branch, timeout, transport) {
  return git(['checkout', '--quiet', '--force', '--detach', `origin/${branch}`], {
    cwd: repoPath,
    timeout,
    transport,
  })
}

/**
 * The clone directory this installer uses for a git URL.
 * @param {string} url - Git URL.
 * @param {string} checkoutRoot - Configured clone root.
 * @returns {string} Absolute directory.
 */
export function cachePath(url, checkoutRoot) {
  return join(resolve(expandHome(checkoutRoot)), cloneDirectoryName(url))
}

/**
 * Whether two remote addresses name the same repository.
 * @param {string} left - Address A.
 * @param {string} right - Address B.
 * @returns {boolean} True when both normalize to the same address.
 */
export function sameRemote(left, right) {
  const normalize = (value) => String(value ?? '').trim()
    .replace(/^git\+/, '')
    .replace(/\.git$/i, '')
    .replace(/\/+$/, '')
    .toLowerCase()
  const a = normalize(left)
  return a.length > 0 && a === normalize(right)
}

/**
 * Clone a repository into a new directory.
 * @param {string} url - Git URL.
 * @param {string} destination - Empty destination.
 * @param {number} timeout - Git timeout.
 * @param {Record<string, any>} [transport] - Child-only transport settings.
 * @returns {Promise<ReturnType<typeof run>>} Result.
 */
export async function cloneRepo(url, destination, timeout, transport) {
  return git([...githubOptions(url, transport), 'clone', '--quiet', url, destination], { timeout, transport })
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
 * List npm tarball entries once so every declared patch can be checked by its exact path.
 * @param {string} tarball - Tarball path.
 * @param {number} timeout - Command timeout.
 * @returns {Promise<{ ok: true, entries: Set<string> } | { ok: false, reason: string, detail?: string }>} Result.
 */
export async function listTarballEntries(tarball, timeout) {
  const tar = await resolveExecutable('tar')
  if (tar === null) return { ok: false, reason: 'pack-failed', detail: 'tar is not available' }
  const result = await run(tar, ['-tzf', tarball], { timeout })
  if (!result.ok) return { ok: false, reason: 'pack-failed', detail: result.stderr || result.message }
  return { ok: true, entries: new Set(result.stdout.split(/\r?\n/)) }
}

/**
 * Build (optional) and pack a checkout into a new archive directory. The
 * checkout may be a managed clone or a registered local git working tree; only
 * `npm pack --pack-destination` writes, and it writes outside the checkout.
 * @param {{ dir: string, buildCommand?: string }} repo - Checkout with its build command.
 * @param {{ commandTimeoutMs: number, defaultBuildCommand?: string }} settings - Settings.
 * @param {{ archiveRoot: string, directoryName: string }} target - Destination.
 * @param {{ ignoreScripts?: boolean }} [options] - Skip package lifecycle scripts.
 * @returns {Promise<Record<string, any>>} Pack result.
 */
export async function packRepo(repo, settings, target, { ignoreScripts = false } = {}) {
  const archiveDir = join(target.archiveRoot, target.directoryName)
  await mkdir(archiveDir, { recursive: true, mode: 0o700 })
  const buildCommand = typeof repo.buildCommand === 'string' && repo.buildCommand.trim().length > 0
    ? repo.buildCommand.trim()
    : (settings.defaultBuildCommand ?? '').trim()
  // npm and the optional build command are installer-started children too, so
  // the same CA/proxy/skip-verify overrides apply without touching the machine.
  const transport = transportEnvironment(settings)

  let buildOutput = ''
  if (buildCommand.length > 0) {
    const built = await shell(buildCommand, { cwd: repo.dir, timeout: settings.commandTimeoutMs, env: transport })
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
  if (ignoreScripts || buildCommand.length > 0) args.push('--ignore-scripts')
  const packed = await run(npm, args, {
    cwd: repo.dir,
    timeout: settings.commandTimeoutMs,
    env: { npm_config_color: 'false', ...transport },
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
