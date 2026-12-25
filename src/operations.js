import { randomUUID } from 'node:crypto'
import { isIP } from 'node:net'
import { access, mkdir, mkdtemp, readdir, realpath, rm, stat, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { basename, isAbsolute, join, normalize, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  archiveDirectoryName,
  branchName,
  isInside,
  normalizeSettings,
  repoFlags,
  sourceOf,
  statusOf,
} from './model.js'
import {
  cachePath,
  checkoutInfo,
  checkoutRemote,
  cloneDirectoryName,
  cloneRepo,
  expandHome,
  fetchBranch,
  fileDigest,
  git,
  githubOptions,
  packRepo,
  readJson,
  readTarballManifest,
  sameRemote,
  listTarballEntries,
  workingTreeDirty,
} from './git.js'
import { commitEntryType, commitFile, extractCommit, localBranchTip } from './local-git.js'
import {
  compareVersions, compareInstallerCommits, INSTALLER_COMMIT,
  INSTALLER_PACKAGE,
  INSTALLER_REPOSITORY,
  INSTALLER_VERSION,
  isFullCommit,
  readUpstreamInstaller,
} from './installer-update.js'
import { CERTIFICATE_REASON, isCertificateFailure } from './tls.js'
import { anonymousGithubAuth, createGithubAuth, publicGithubAuth } from './github-auth.js'
import { activationState, attemptActivation, disposeActivation } from './activation.js'
import { inspectPackage, readProfileLock } from './profile-resolution.js'
import { registryPath } from './store.js'
import {
  TrackingError,
  downloadTrackingBlobs,
  githubRepository,
  materializeTrackingTree,
  readTrackingManifest,
  readTrackingTree,
  removeTrackingTree,
  resolveTrackingBranch,
  trackingCacheRoot,
} from './tracking.js'

// Process start stays stable across Client refreshes and Host plugin reloads.
const HOST_RUN = `${process.pid}:${performance.timeOrigin}`
// A successful self-install can reload this module before the old request settles.
const operationLocks = globalThis[Symbol.for('dk-dsh-installer.operation-locks')] ??= new Map()
// Mutations are queued per profile so a second request waits instead of failing.
// Shared operations run together; an exclusive operation waits for them and runs alone.
function pumpOperationQueue(profileDir, state) {
  while (state.queue.length > 0) {
    const next = state.queue[0]
    if (next.exclusive) {
      if (state.active > 0) return
      state.queue.shift()
      state.active += 1
      state.exclusiveActive = true
      next.start()
      return
    }
    // Shared work runs alongside shared work, never underneath an exclusive job.
    if (state.exclusiveActive) return
    state.queue.shift()
    state.active += 1
    next.start()
    if (state.queue[0]?.exclusive === true) return
  }
  if (state.active === 0) operationLocks.delete(profileDir)
}

function acquireOperationLock(profileDir, exclusive, signal) {
  signal?.throwIfAborted()
  let state = operationLocks.get(profileDir)
  if (state === undefined) {
    state = { active: 0, queue: [], exclusiveActive: false }
    operationLocks.set(profileDir, state)
  }
  return new Promise((resolve, reject) => {
    const cancel = () => {
      const index = state.queue.indexOf(entry)
      if (index < 0) return
      state.queue.splice(index, 1)
      reject(signal.reason)
      pumpOperationQueue(profileDir, state)
    }
    const entry = { exclusive, start: () => {
      signal?.removeEventListener('abort', cancel)
      resolve(state)
    } }
    signal?.addEventListener('abort', cancel, { once: true })
    state.queue.push(entry)
    pumpOperationQueue(profileDir, state)
  })
}
const SKIP_DIRECTORIES = new Set(['node_modules', '.git', 'dist', 'build', 'coverage', '.cache', '.next', '.turbo', '.output'])
const MAX_INSTALLER_TARBALL_BYTES = 64 * 1024 * 1024

// Remote checks are independent; a small pool keeps a long registry from costing
// one network round trip per entry without hammering the same host.
const CHECK_CONCURRENCY = 6

/**
 * Map items with bounded concurrency, preserving input order in the result.
 * @template T, R
 * @param {T[]} items - Inputs.
 * @param {number} limit - Maximum in-flight operations.
 * @param {(item: T, index: number) => Promise<R>} run - Worker.
 * @returns {Promise<R[]>} Results in input order.
 */
async function mapLimit(items, limit, run) {
  const results = new Array(items.length)
  let next = 0
  const worker = async () => {
    while (next < items.length) {
      const index = next
      next += 1
      results[index] = await run(items[index], index)
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return results
}

export class OperationError extends Error {
  /**
   * @param {string} code - Stable reason code the page translates.
   * @param {string} [detail] - Operator-facing detail.
   */
  constructor(code, detail) {
    super(code)
    this.name = 'OperationError'
    this.code = code
    this.detail = detail
  }
}

// Progress is shared across panels. Never publish raw command output or an exception object.
function diagnosticDetail(value) {
  if (typeof value !== 'string') return undefined
  const text = value.replace(/\x1b\[[0-9;]*m/g, '')
    .replace(/(https?:\/\/)[^\s/]+@/gi, '$1[redacted]@')
    .replace(/(https?:\/\/[^\s?#]+)[?#]\S+/gi, '$1?[redacted]')
    .replace(/((?:authorization|cookie|_?auth(?:token)?|token|password|secret|api[_-]?key)["']?\s*[:=]\s*)[^\r\n]+/gi, '$1[redacted]')
    .replace(/\b(?:bearer\s+\S+|gh[pousr]_\w+|github_pat_\w+|npm_\w{20,})/gi, '[redacted]')
    .trim()
  return text.length > 6000 ? `${text.slice(0, 2000)}\n…\n${text.slice(-3997)}` : text || undefined
}

function githubRemote(url) {
  const normalized = scanRegistrationUrl(url)?.replace(/^https:\/\/github\.com:443\//i, 'https://github.com/')
  if (!/^https?:\/\/(?:www\.)?github\.com\/[^/]+\/[^/?#]+\/?$/i.test(normalized)) return undefined
  return githubRepository(normalized)
}

function remoteApi(url, settings) {
  return ['api', 'auto'].includes(settings.githubMode) ? githubRemote(url) : undefined
}

function needsGit(repo, settings) {
  return sourceOf(repo) !== 'tgz' && !(sourceOf(repo) === 'git' && remoteApi(repo.url, settings))
}

// Retry transport failures only, not validation or installation errors.
async function withRemote(url, settings, viaGit, viaApi) {
  const repository = remoteApi(url, settings)
  if (!repository) return viaGit()
  if (settings.githubMode === 'auto') {
    try { return await viaGit() } catch (error) {
      if (!['timeout', 'clone-failed', 'fetch-failed', 'git-unavailable', CERTIFICATE_REASON].includes(error.code)) throw error
    }
  }
  try { return await viaApi(repository) } catch (error) {
    if (error instanceof TrackingError) throw new OperationError(error.code, error.detail ?? error.message)
    throw error
  }
}

function networkSettings(input) {
  const settings = normalizeSettings(input)
  if (input.githubMode !== undefined && settings.githubMode !== input.githubMode) throw new OperationError('invalid-settings', 'Invalid GitHub mode')
  if ((input.githubIp !== undefined && typeof input.githubIp !== 'string')
    || (settings.githubIp && (!isIP(settings.githubIp) || settings.githubIp.includes('%')))) {
    throw new OperationError('invalid-settings', 'githubIp must be an IPv4 or IPv6 address')
  }
  if (settings.gitCaFile && !isAbsolute(expandHome(settings.gitCaFile))) {
    throw new OperationError('invalid-settings', 'gitCaFile must be an absolute path to a PEM bundle')
  }
  if (settings.httpsProxy) {
    if (!URL.canParse(settings.httpsProxy)) throw new OperationError('invalid-settings', 'httpsProxy must be a valid URL')
    if (!['http:', 'https:', 'socks4:', 'socks5:'].includes(new URL(settings.httpsProxy).protocol)) {
      throw new OperationError('invalid-settings', 'httpsProxy must use http, https, socks4 or socks5')
    }
  }
  return settings
}

/**
 * Turn a failed child process into an OperationError, keeping certificate
 * failures distinct from ordinary network failures.
 * @param {{ stderr?: string, message?: string, timedOut?: boolean }} result - Command result.
 * @param {string} fallback - Reason code for non-certificate failures.
 * @returns {OperationError} Failure.
 */
function commandFailure(result, fallback) {
  const stderr = result?.stderr?.trim()
  const detail = (result?.timedOut ? `Git timed out${stderr ? `: ${stderr}` : ''}`
    : stderr || result?.reason || `Git ${fallback} (${result?.code ?? 'no exit status'}; no diagnostic output)`).slice(-6000)
  return new OperationError(isCertificateFailure(detail) ? CERTIFICATE_REASON : fallback, detail)
}

/**
 * The Host's profile service. The service accessor is used first because it is
 * how this plugin already reaches services that are not listed in `inject`.
 * @param {any} [ctx] - Host context.
 * @returns {any} Profile context, when the Host provides one.
 */
function hostProfileContext(ctx) {
  return ctx?.get?.('profileContext') ?? ctx?.profileContext
}

/**
 * The active profile directory exposed by the Host.
 * The DSH process has no DSH_PROFILE_DIR/DSH_PROFILE: dsh-shell-env sets them
 * only in the shells it spawns for tool calls. Keep the environment as a
 * fallback for shells and tests that do not build a Host context.
 * @param {any} [ctx] - Host context.
 * @returns {string} Current profile directory.
 */
export function profileDirectory(ctx) {
  const context = hostProfileContext(ctx)
  const fromContext = typeof context === 'string'
    ? context
    : [context?.dir, context?.directory, context?.profileDir]
      .find((value) => typeof value === 'string' && value.trim().length > 0)
  if (typeof fromContext === 'string' && fromContext.trim().length > 0) return fromContext.trim()
  const configured = process.env.DSH_PROFILE_DIR
  if (configured !== undefined && configured.trim().length > 0) return configured.trim()
  const home = process.env.DSH_HOME !== undefined && process.env.DSH_HOME.trim().length > 0
    ? process.env.DSH_HOME.trim()
    : join(homedir(), '.dsh')
  return join(home, 'profiles', process.env.DSH_PROFILE ?? 'desktop')
}

/**
 * @param {any} [ctx] - Host context.
 * @param {string} dir - Profile directory.
 * @returns {string} Profile name.
 */
function profileName(ctx, dir) {
  const context = hostProfileContext(ctx)
  const fromContext = context !== null && typeof context === 'object' ? context.name : undefined
  if (typeof fromContext === 'string' && fromContext.trim().length > 0) return fromContext.trim()
  return process.env.DSH_PROFILE ?? basename(dir)
}

/**
 * @param {any} [ctx] - Host context.
 * @returns {Promise<{ dir: string, name: string, manifest: any, path: string, lock: Awaited<ReturnType<typeof readProfileLock>> }>} Profile snapshot.
 */
async function readProfile(ctx) {
  const dir = profileDirectory(ctx)
  const path = join(dir, 'package.json')
  const result = await readJson(path)
  if (!result.ok) throw new OperationError('profile-missing', `${path}: ${result.message ?? result.reason}`)
  if (result.value === null || typeof result.value !== 'object' || Array.isArray(result.value)) {
    throw new OperationError('profile-missing', `${path} is not a profile manifest`)
  }
  return { dir, name: profileName(ctx, dir), manifest: result.value, path, lock: await readProfileLock(dir) }
}

/** @param {any} manifest @param {string} name @returns {string | undefined} Saved dependency spec. */
function dependencySpec(manifest, name) {
  const dependencies = manifest?.dependencies
  if (dependencies === null || typeof dependencies !== 'object' || Array.isArray(dependencies)) return undefined
  const spec = Object.hasOwn(dependencies, name) ? dependencies[name] : undefined
  return typeof spec === 'string' ? spec : undefined
}

/**
 * Resolve a saved dependency spec to a local path.
 * @param {string} spec - Saved spec.
 * @param {string} profileDir - Profile directory.
 * @returns {string | undefined} Local path.
 */
function dependencyPath(spec, profileDir) {
  if (!spec.startsWith('file:')) return undefined
  const raw = spec.slice('file:'.length)
  if (raw.length === 0) return undefined
  if (raw.startsWith('~/')) return resolve(expandHome(raw))
  return isAbsolute(raw) ? resolve(raw) : resolve(profileDir, raw)
}

/**
 * An install counts only when the profile still uses the tarball the installer
 * produced. Remote and local git installs are pinned by commit, tarball
 * registrations by the digest of the archive that was installed.
 */
function trackedInstall(repo, profile, installed) {
  const { spec, developmentLink } = installed
  const last = repo.lastInstall
  if (profile.lock.error || developmentLink || switchFailureFor(repo, profile)
    || !spec || !last?.tarball || dependencyPath(spec, profile.dir) !== resolve(last.tarball)) return false
  return sourceOf(repo) === 'tgz' ? typeof last.digest === 'string' : typeof last.commit === 'string'
}

function profilePackage(profile, name) {
  return inspectPackage(profile, name, dependencySpec(profile.manifest, name))
}

function hasPackageRecord(profile, name) {
  const bundles = profile.manifest.dsh?.profile?.bundles
  return Object.hasOwn(profile.manifest.dependencies ?? {}, name)
    || Object.hasOwn(profile.lock.dependencies ?? {}, name)
    || (Array.isArray(bundles) && bundles.includes(name))
}

function switchFailureFor(repo, profile) {
  const dir = resolve(profile.dir)
  return repo.switchFailures?.find((failure) => failure.profileDir === dir)
}

function switchFailuresAfter(repo, profile, next) {
  const dir = resolve(profile.dir)
  const failures = (repo.switchFailures ?? []).filter((failure) => failure.profileDir !== dir)
  if (next !== undefined) failures.push({ profileDir: dir, ...next })
  return { switchFailures: failures.length > 0 ? failures : undefined }
}

function requireProfileLock(profile) {
  if (profile.lock.error) throw new OperationError('profile-resolution', profile.lock.error)
}

async function verifyPackagedInstall(ctx, packed, developmentTargets) {
  const profile = await readProfile(ctx)
  requireProfileLock(profile)
  const name = packed.manifest.name
  const { spec, resolution, moduleDir, moduleReal, developmentLink } = await profilePackage(profile, name)
  const archive = resolve(packed.tarball)
  if (spec === undefined) throw new OperationError('install-failed', 'the profile does not list the package after installation')
  if (dependencyPath(spec, profile.dir) !== archive) {
    throw new OperationError('install-failed', `the profile saved ${spec}, not the new tarball`)
  }
  if (developmentLink !== undefined || (moduleReal !== undefined && developmentTargets.some((dir) => isInside(dir, moduleReal)))) {
    throw new OperationError('install-failed', `the package still resolves to a development checkout: ${developmentLink ?? moduleReal}`)
  }
  // pnpm may append peer/patch qualifiers to the importer's tarball reference.
  const resolutionPath = typeof resolution === 'string'
    ? dependencyPath(resolution, profile.dir) : undefined
  const qualifiedPath = typeof resolution === 'string'
    ? dependencyPath(resolution.replace(/\.tgz(?=\(|::).+$/i, '.tgz'), profile.dir) : undefined
  if (profile.lock.present && resolutionPath !== archive && qualifiedPath !== archive) {
    throw new OperationError('install-failed', `pnpm-lock.yaml resolved ${name} to ${resolution ?? 'no entry'}, not the new tarball`)
  }
  if (moduleReal === undefined) throw new OperationError('install-failed', `installed package is missing at ${moduleDir}`)
  const installed = await readJson(join(moduleReal, 'package.json'))
  if (!installed.ok || installed.value?.name !== name || installed.value?.version !== packed.manifest.version) {
    throw new OperationError('install-failed', 'the installed package name or version does not match the tarball')
  }
  return profile
}

/**
 * Read the manifest of a package installed through a saved file: dependency.
 * @param {string} spec - Saved spec.
 * @param {string} profileDir - Profile directory.
 * @param {number} timeout - Tar timeout.
 * @returns {Promise<any | undefined>} Manifest.
 */
async function installedManifest(spec, profileDir, timeout) {
  const target = dependencyPath(spec, profileDir)
  if (target === undefined) return undefined
  if (target.endsWith('.tgz')) {
    const result = await readTarballManifest(target, timeout)
    return result.ok ? result.manifest : undefined
  }
  const result = await readJson(join(target, 'package.json'))
  return result.ok ? result.value : undefined
}

/** @param {any} manifest @returns {string[]} Package-relative patch files in declaration order. */
function bundlePatchFiles(manifest) {
  const value = manifest.dsh?.bundle?.patch
  const files = Array.isArray(value) ? value : [value]
  if (!files.length || files.some((file) => typeof file !== 'string' || !file.trim())) {
    throw new OperationError('not-bundle', `${manifest.name}: dsh.bundle.patch must be a file path or a non-empty list of file paths`)
  }
  return files.map((file) => {
    const path = normalize(file)
    if (isAbsolute(path) || path === '..' || path.startsWith(`..${sep}`)) {
      throw new OperationError('not-bundle', `${manifest.name}: ${file} must be relative to the package directory`)
    }
    return path
  })
}

/**
 * Validate that a directory is a local plugin bundle.
 * @param {string} repoPath - Repository root.
 * @returns {Promise<{ manifest: any }>} Bundle facts.
 */
async function readBundle(repoPath) {
  const result = await readJson(join(repoPath, 'package.json'))
  if (!result.ok) throw new OperationError(result.reason, `${repoPath}: ${result.message ?? 'no package.json'}`)
  const manifest = result.value
  if (manifest === null || typeof manifest !== 'object' || Array.isArray(manifest)) {
    throw new OperationError('no-manifest', `${repoPath}/package.json is not a package manifest`)
  }
  const name = typeof manifest.name === 'string' ? manifest.name.trim() : ''
  const version = typeof manifest.version === 'string' ? manifest.version.trim() : ''
  if (name.length === 0 || version.length === 0) throw new OperationError('no-manifest', 'package name or version is missing')
  const root = await realpath(repoPath)
  for (const patch of bundlePatchFiles(manifest)) {
    const path = await realpath(join(root, patch)).catch(() => undefined)
    if (path === undefined) throw new OperationError('not-bundle', `${name} declares ${patch}, but the file is missing or inaccessible`)
    if (!isInside(root, path)) throw new OperationError('not-bundle', `${name}: ${patch} points outside its own directory`)
    if (!(await stat(path)).isFile()) throw new OperationError('not-bundle', `${name}: ${patch} is not a file`)
  }
  return { manifest }
}

/**
 * Read and validate a bundle manifest from a committed tree. Unlike readBundle,
 * this never consults the developer's working tree, index or untracked files.
 * @param {string} repoPath - Repository root.
 * @param {string} commit - Full commit id.
 * @param {number} timeout - Git timeout.
 * @returns {Promise<{ manifest: any }>} Bundle facts.
 */
async function readCommitBundle(repoPath, commit, timeout) {
  const result = await commitFile(repoPath, commit, 'package.json', timeout)
  if (!result.ok) throw new OperationError('no-manifest', result.detail)
  let manifest
  try {
    manifest = JSON.parse(result.content)
  } catch (error) {
    throw new OperationError('no-manifest', `${repoPath}@${commit}: ${error instanceof Error ? error.message : String(error)}`)
  }
  if (manifest === null || typeof manifest !== 'object' || Array.isArray(manifest)) {
    throw new OperationError('no-manifest', `${repoPath}@${commit}: package.json is not a package manifest`)
  }
  const name = typeof manifest.name === 'string' ? manifest.name.trim() : ''
  const version = typeof manifest.version === 'string' ? manifest.version.trim() : ''
  if (name.length === 0 || version.length === 0) throw new OperationError('no-manifest', 'package name or version is missing')
  for (const patch of bundlePatchFiles(manifest)) {
    const type = await commitEntryType(repoPath, commit, patch.split(sep).join('/'), timeout)
    if (type !== 'blob') {
      throw new OperationError('not-bundle', `${name} declares ${patch}, but the file is missing or not a file in ${commit}`)
    }
  }
  return { manifest }
}

/** @param {number} timeout @param {Record<string, any>} [settings] @returns {Promise<any>} Git availability. */
async function requireGit(timeout, settings) {
  const result = await git(['--version'], { timeout, transport: settings })
  if (!result.ok) throw new OperationError('git-unavailable', result.stderr || result.message)
}

/** @param {any} repo @returns {string} A label for duplicate errors. */
function entryLabel(repo) {
  return repo.url ?? repo.path ?? repo.id
}

/**
 * Facts about the managed clone and the installed package behind one entry.
 * @param {any} repo - Registry entry.
 * @param {any} settings - Installer settings.
 * @param {Awaited<ReturnType<typeof readProfile>>} profile - Current profile.
 * @returns {Promise<any>} Enriched repository.
 */
async function derive(repo, settings, profile) {
  const source = sourceOf(repo)
  const resolution = await profilePackage(profile, repo.packageName)
  const { spec: installedSpec, developmentLink } = resolution
  const installed = installedSpec !== undefined || developmentLink !== undefined
  const tracked = trackedInstall(repo, profile, resolution)
  const failure = switchFailureFor(repo, profile)
  // An activation is this process's attempt to mount the installed rows; it
  // only counts while its fiber is alive, so a dead mount reads as a restart.
  const activation = activationState(profile.dir, repo.packageName)
  const disk = installed && resolution.moduleReal
    ? await readJson(join(resolution.moduleReal, 'package.json')) : undefined
  const installedVersion = disk?.ok && disk.value?.name === repo.packageName ? disk.value.version : undefined
  const { switchFailures, ...publicRepo } = repo
  const base = {
    ...publicRepo,
    source,
    dir: source === 'git'
      ? cachePath(repo.url ?? '', settings.checkoutRoot)
      : source === 'local-git' ? repo.path : undefined,
    installed,
    installedSpec,
    developmentLink,
    switchFailure: failure === undefined ? undefined : {
      detail: failure.detail,
      restartPending: failure.hostRun === HOST_RUN,
    },
    tracked,
    batchEligible: repo.packageName !== INSTALLER_PACKAGE && tracked,
    restartPending: tracked
      && repo.lastInstall.application === 'restart-required'
      && repo.lastInstall.hostRun === HOST_RUN
      && activation?.kind !== 'live',
    activation: activation === undefined
      ? undefined
      : { kind: activation.kind, reason: activation.reason, detail: activation.detail },
    installedVersion: developmentLink ? undefined : installedVersion,
    archiveMismatch: Boolean(installedSpec && !developmentLink && repo.lastInstall?.tarball
      && dependencyPath(installedSpec, profile.dir) !== resolve(repo.lastInstall.tarball)),
  }
  if (source === 'git') return deriveRemote(repo, settings, base)
  if (source === 'local-git') return deriveLocalGit(repo, settings, base)
  return deriveTarball(repo, settings, base)
}

/** @param {any} base @param {string} code @param {string} [detail] @returns {any} Error entry. */
function errorEntry(base, code, detail) {
  return {
    ...base,
    status: 'error',
    error: code,
    errorDetail: detail,
    flags: repoFlags({ installed: base.installed, error: true }),
  }
}

/**
 * Derive status for a remote entry from the managed clone and the last fetched
 * branch tip.
 * @param {any} repo - Registry entry.
 * @param {any} settings - Settings.
 * @param {any} base - Shared facts.
 * @returns {Promise<any>} Enriched entry.
 */
async function deriveRemote(repo, settings, base) {
  const { installed, tracked, dir } = base
  if (repo.url === undefined) {
    return errorEntry(base, 'no-remote-url', 'the entry has no git URL; remove it and register the remote again')
  }

  const branch = repo.branch ?? 'main'
  const github = githubRemote(repo.url)
  if (github && (settings.githubMode === 'api' || repo.lastCheck?.gitCommit || repo.lastCheck?.withoutClone
      || (settings.githubMode === 'auto' && repo.lastCheck?.error)
      || (settings.githubMode === 'auto' && repo.lastCheck?.apiCommit))) {
    const commit = settings.githubMode === 'api' ? repo.lastCheck?.apiCommit : repo.lastCheck?.gitCommit ?? repo.lastCheck?.apiCommit
    const error = repo.lastCheck?.error !== undefined
    const updateKnown = !error && tracked && !!commit
    const updateAvailable = updateKnown && repo.lastInstall.commit !== commit
    return { ...base, branch, commit, remoteCommit: commit, updateAvailable,
      status: statusOf({ installed, updateAvailable, updateKnown, error }),
      error: repo.lastCheck?.errorReason, errorDetail: repo.lastCheck?.error, flags: repoFlags({ installed, updateAvailable, error }) }
  }
  const info = await checkoutInfo(dir, settings.gitTimeoutMs, branch, settings)
  if (!info.ok) {
    const missing = info.reason === 'missing-path'
    return {
      ...base,
      status: statusOf({ installed, missing, error: !missing }),
      error: missing ? undefined : info.reason,
      errorDetail: missing ? undefined : info.detail,
      flags: repoFlags({ installed, missing, error: !missing }),
    }
  }

  if (!sameRemote(info.remote, repo.url)) {
    return {
      ...base,
      ...info,
      branch,
      status: 'error',
      error: 'clone-mismatch',
      errorDetail: `the clone tracks ${info.remote || 'no remote'}, expected ${repo.url}`,
      flags: repoFlags({ installed, error: true }),
    }
  }

  let sourceManifest
  try {
    sourceManifest = (await readBundle(dir)).manifest
  } catch (error) {
    return {
      ...base,
      ...info,
      branch,
      status: 'error',
      error: error instanceof OperationError ? error.code : 'no-manifest',
      errorDetail: error instanceof OperationError ? error.detail : String(error),
      flags: repoFlags({ installed, error: true }),
    }
  }

  const checkFailed = repo.lastCheck?.error !== undefined
  const checkReason = repo.lastCheck?.errorReason
    ?? (checkFailed && isCertificateFailure(repo.lastCheck.error) ? CERTIFICATE_REASON : undefined)
  const updateKnown = !checkFailed && tracked && info.remoteCommit !== undefined
  const updateAvailable = updateKnown && repo.lastInstall.commit !== info.remoteCommit
  return {
    ...base,
    ...info,
    branch,
    commit: info.remoteCommit ?? info.commit,
    packageVersion: sourceManifest.version,
    buildSuggested: needsBuildHint(sourceManifest, repo, settings),
    updateAvailable,
    status: statusOf({ installed, updateAvailable, updateKnown, error: checkFailed }),
    error: checkReason,
    errorDetail: checkReason === undefined ? undefined : repo.lastCheck?.error,
    flags: repoFlags({ installed, updateAvailable }),
  }
}

/**
 * Derive status for a local git entry from the selected branch's tip. The
 * checkout, index and untracked files are only inspected for the informational
 * dirty flag; they never define the installed source.
 * @param {any} repo - Registry entry.
 * @param {any} settings - Settings.
 * @param {any} base - Shared facts.
 * @returns {Promise<any>} Enriched entry.
 */
async function deriveLocalGit(repo, settings, base) {
  const { installed, tracked } = base
  if (typeof repo.path !== 'string' || repo.path.length === 0) {
    return errorEntry(base, 'no-local-path', 'the entry has no local path; remove it and register the directory again')
  }
  const info = await checkoutInfo(repo.path, settings.gitTimeoutMs, undefined, settings)
  if (!info.ok) return errorEntry(base, info.reason, info.detail)

  const branch = branchName(repo.branch) ?? (info.branch !== 'HEAD' ? branchName(info.branch) : undefined)
  if (branch === undefined) {
    return errorEntry(base, 'branch-missing', 'no local branch is selected; register the repository again with a branch')
  }
  const tip = await localBranchTip(repo.path, branch, settings.gitTimeoutMs)
  if (!tip.ok) return errorEntry(base, 'branch-missing', tip.detail)

  let manifest
  try {
    manifest = (await readCommitBundle(repo.path, tip.commit, settings.gitTimeoutMs)).manifest
  } catch (error) {
    return errorEntry(
      base,
      error instanceof OperationError ? error.code : 'no-manifest',
      error instanceof OperationError ? error.detail : String(error),
    )
  }
  if (manifest.name !== repo.packageName) {
    return errorEntry(base, 'manifest-mismatch', `${repo.path}@${branch} declares ${manifest.name}, expected ${repo.packageName}`)
  }

  const dirtyResult = await workingTreeDirty(repo.path, settings.gitTimeoutMs)
  const dirty = dirtyResult.ok ? dirtyResult.dirty : undefined
  const updateKnown = tracked
  const updateAvailable = updateKnown && repo.lastInstall.commit !== tip.commit
  return {
    ...base,
    ...info,
    commit: tip.commit,
    branch,
    dirty,
    packageVersion: manifest.version,
    buildSuggested: needsBuildHint(manifest, repo, settings),
    updateAvailable,
    status: statusOf({ installed, updateAvailable, updateKnown }),
    flags: repoFlags({ installed, updateAvailable }),
  }
}

/**
 * Derive status for a registered .tgz. A moved or deleted archive is its own
 * state so the page can say the archive is missing instead of a generic check
 * failure.
 * @param {any} repo - Registry entry.
 * @param {any} settings - Settings.
 * @param {any} base - Shared facts.
 * @returns {Promise<any>} Enriched entry.
 */
async function deriveTarball(repo, settings, base) {
  const { installed, tracked } = base
  if (typeof repo.path !== 'string' || repo.path.length === 0) {
    return errorEntry(base, 'no-local-path', 'the entry has no archive path; remove it and register the archive again')
  }
  let info
  try {
    info = await stat(repo.path)
  } catch {
    return {
      ...base,
      status: 'archive-missing',
      archiveMissing: true,
      errorDetail: `the archive is missing at ${repo.path}`,
      flags: repoFlags({ installed, error: true }),
    }
  }
  if (!info.isFile()) {
    return {
      ...base,
      status: 'archive-missing',
      archiveMissing: true,
      errorDetail: `${repo.path} is not a file`,
      flags: repoFlags({ installed, error: true }),
    }
  }

  const manifestResult = await readTarballManifest(repo.path, settings.commandTimeoutMs)
  if (!manifestResult.ok) return errorEntry(base, manifestResult.reason, manifestResult.detail)
  const manifest = manifestResult.manifest
  if (manifest?.name !== repo.packageName) {
    return errorEntry(base, 'manifest-mismatch', `${repo.path} contains ${manifest?.name}, expected ${repo.packageName}`)
  }

  const digestResult = await fileDigest(repo.path)
  if (!digestResult.ok) {
    return {
      ...base,
      status: 'archive-missing',
      archiveMissing: true,
      errorDetail: digestResult.detail,
      flags: repoFlags({ installed, error: true }),
    }
  }
  const updateKnown = tracked
  const updateAvailable = updateKnown && repo.lastInstall.digest !== digestResult.digest
  return {
    ...base,
    digest: digestResult.digest,
    packageVersion: typeof manifest.version === 'string' ? manifest.version : undefined,
    updateAvailable,
    status: statusOf({ installed, updateAvailable, updateKnown }),
    flags: repoFlags({ installed, updateAvailable }),
  }
}

/** @param {any} result @returns {Record<string, any>} Small install result for the page. */
function installSummary(result) {
  const output = typeof result?.packageResult?.output === 'string' ? result.packageResult.output : ''
  return {
    application: result?.application,
    changed: result?.changed,
    restartReason: result?.restartReason,
    version: result?.version,
    warnings: result?.warnings,
    pendingBuilds: result?.pendingBuilds,
    error: result?.error?.code,
    output: output.length > 6000 ? output.slice(-6000) : output,
  }
}

/** @param {string} name @param {string} path @returns {string} Unique archive directory name. */
async function uniqueArchiveDirectory(name, root) {
  const base = archiveDirectoryName(name)
  let candidate = join(root, base)
  for (let attempt = 0; attempt < 8; attempt += 1) {
    try {
      await access(candidate)
      candidate = join(root, `${base}-${Math.random().toString(36).slice(2, 6)}`)
    } catch {
      return candidate
    }
  }
  throw new OperationError('operation-error', 'could not allocate a unique archive directory')
}

/**
 * Resolve a configured local installer tarball.
 * @param {string} value - Absolute path, `file:` path or `file://` URL.
 * @returns {string | undefined} Absolute path.
 */
function localInstallerTarball(value) {
  if (value.startsWith('file://')) {
    try {
      return fileURLToPath(value)
    } catch {
      return undefined
    }
  }
  if (value.startsWith('file:')) return value.slice('file:'.length)
  // A relative path would resolve against the installer's process cwd, so only
  // accept an explicit absolute path (or an absolute file: URL) here.
  const expanded = expandHome(value)
  return isAbsolute(expanded) ? expanded : undefined
}

/**
 * Validate an installer tarball and return its manifest.
 * @param {string} path - Local `.tgz` path.
 * @param {any} settings - Installer settings.
 * @returns {Promise<any>} Manifest.
 */
async function installerTarballManifest(path, settings) {
  const result = await readTarballManifest(path, settings.commandTimeoutMs)
  if (!result.ok) {
    throw new OperationError('installer-source-invalid', `${path}: ${result.detail ?? result.reason}`)
  }
  const manifest = result.manifest
  if (manifest?.name !== INSTALLER_PACKAGE) {
    throw new OperationError('installer-source-invalid', `${path} contains ${manifest?.name ?? 'no package'}, expected ${INSTALLER_PACKAGE}`)
  }
  bundlePatchFiles(manifest)
  return manifest
}

const INSTALLER_DOWNLOAD_FAILURES = new Set([
  'tracking-network',
  'tracking-http',
  'tracking-timeout',
  'tracking-too-large',
])

/**
 * Resolve the spec handed to the DSH plugin manager for a self-update.
 *
 * With no configured source, the checked commit is downloaded through
 * `api.github.com`, verified and packed locally, so the update never needs Git
 * access to github.com. A configured `.tgz` URL or local file is downloaded or
 * read and validated first, exactly as before.
 * @param {any} settings - Installer settings.
 * @param {{ commit: string, version: string }} candidate - Checked Installer candidate.
 * @param {typeof fetch} fetchInstaller - Fetch implementation.
 * @param {string} blobDir - Verified Git blob cache directory.
 * @returns {Promise<string>} `file:` spec for the verified local archive.
 */
async function installerInstallSpec(settings, candidate, fetchInstaller, blobDir) {
  const configured = typeof settings.installerTarball === 'string' ? settings.installerTarball.trim() : ''
  if (configured.length === 0) {
    let packed
    try {
      packed = await packGithubCommit({
        fetchGitHub: fetchInstaller,
        repository: INSTALLER_REPOSITORY,
        sha: candidate.commit,
        packageName: INSTALLER_PACKAGE,
        version: candidate.version,
        settings,
        blobDir,
      })
    } catch (error) {
      // A transport or HTTP failure is a download failure for the page; a
      // certificate failure and API rate limiting keep their own reason codes.
      if (error instanceof OperationError && INSTALLER_DOWNLOAD_FAILURES.has(error.code)) {
        throw new OperationError('installer-source-failed', error.detail)
      }
      throw error
    }
    return `file:${packed.tarball}`
  }

  let tarball
  if (/^https?:\/\//i.test(configured)) {
    let response
    try {
      response = await fetchInstaller(configured, {
        redirect: 'follow',
        signal: AbortSignal.timeout(settings.commandTimeoutMs),
      })
    } catch (error) {
      const detail = String(error?.message ?? error).slice(-6000)
      throw new OperationError(isCertificateFailure(error) ? CERTIFICATE_REASON : 'installer-source-failed', detail)
    }
    if (response === undefined || response === null || !response.ok) {
      await response?.body?.cancel?.()
      throw new OperationError('installer-source-failed', `the installer tarball URL returned HTTP ${response?.status ?? 'no response'}`)
    }
    const declared = Number(response.headers?.get?.('content-length'))
    if (Number.isFinite(declared) && declared > MAX_INSTALLER_TARBALL_BYTES) {
      await response.body?.cancel?.()
      throw new OperationError('installer-source-failed', 'the installer tarball is too large')
    }
    let bytes
    try {
      bytes = new Uint8Array(await response.arrayBuffer())
    } catch (error) {
      const detail = String(error?.message ?? error).slice(-6000)
      throw new OperationError(isCertificateFailure(error) ? CERTIFICATE_REASON : 'installer-source-failed', detail)
    }
    if (bytes.byteLength === 0 || bytes.byteLength > MAX_INSTALLER_TARBALL_BYTES) {
      throw new OperationError('installer-source-failed', 'the installer tarball is empty or too large')
    }
    const archiveRoot = resolve(expandHome(settings.archiveRoot))
    const directory = await uniqueArchiveDirectory(`${INSTALLER_PACKAGE}-update`, archiveRoot)
    await mkdir(directory, { recursive: true, mode: 0o700 })
    tarball = join(directory, `${INSTALLER_PACKAGE}-${candidate.version}.tgz`)
    await writeFile(tarball, bytes, { mode: 0o600 })
  } else {
    const local = localInstallerTarball(configured)
    if (local === undefined) {
      throw new OperationError('invalid-settings', 'installerTarball must be an http(s) URL or an absolute .tgz path')
    }
    const info = await stat(local).catch(() => undefined)
    if (info === undefined || !info.isFile()) {
      throw new OperationError('installer-source-missing', `the installer tarball does not exist: ${local}`)
    }
    tarball = local
  }

  const manifest = await installerTarballManifest(tarball, settings)
  if (manifest.version !== candidate.version) {
    throw new OperationError('manifest-mismatch', `the installer tarball is ${manifest.version}, but the checked commit is ${candidate.version}`)
  }
  return `file:${tarball}`
}

/**
 * Read a registered repository without fetching.
 * @param {any} store - Registry store.
 * @param {any} repo - Registry entry.
 * @param {any} [ctx] - Host context.
 * @returns {Promise<any>} Enriched entry.
 */
async function inspect(store, repo, ctx) {
  return derive(repo, store.settings(), await readProfile(ctx))
}

/** @param {any} profile @param {string} name @returns {boolean} Whether the profile selects this bundle. */
function trackingEnabled(profile, name) {
  const bundles = profile.manifest?.dsh?.profile?.bundles
  return Array.isArray(bundles) && bundles.includes(name)
}

/**
 * Facts about one plugin that the current profile installed directly from a
 * local `.tgz`. Only direct dependencies are considered; a transitive tarball
 * is not something the user can confirm upstream for this plugin.
 * @param {any} profile - Profile snapshot.
 * @param {string} packageName - Expected package name.
 * @param {any} settings - Installer settings.
 * @returns {Promise<any | undefined>} Facts, or undefined when it is not a local tgz bundle.
 */
async function trackingPackage(profile, packageName, settings) {
  if (packageName === INSTALLER_PACKAGE || !packageName.startsWith('dk-dsh-')) return undefined
  const spec = dependencySpec(profile.manifest, packageName)
  if (typeof spec !== 'string' || !spec.startsWith('file:') || !/\.tgz$/i.test(spec)) return undefined
  const target = dependencyPath(spec, profile.dir)
  if (target === undefined) return undefined
  const resolved = await realpath(target).catch(() => resolve(target))
  let info
  try {
    info = await stat(resolved)
  } catch {
    return undefined
  }
  if (!info.isFile()) return undefined
  const manifestResult = await readTarballManifest(resolved, settings.commandTimeoutMs)
  if (!manifestResult.ok || manifestResult.manifest?.name !== packageName) return undefined
  const manifest = manifestResult.manifest
  try {
    bundlePatchFiles(manifest)
  } catch {
    return undefined
  }
  const version = typeof manifest.version === 'string' ? manifest.version.trim() : ''
  if (version.length === 0) return undefined
  const digest = await fileDigest(resolved)
  if (!digest.ok) return undefined
  return {
    packageName,
    version,
    spec,
    path: resolve(resolved),
    digest: digest.digest,
    enabled: trackingEnabled(profile, packageName),
    manifest,
  }
}

/**
 * All plugins from the current profile installed directly from a local `.tgz`
 * whose name is an installer-managed `dk-dsh-*` bundle.
 * @param {any} profile - Profile snapshot.
 * @param {any} settings - Installer settings.
 * @returns {Promise<any[]>} Facts in dependency declaration order.
 */
async function installedTrackingPackages(profile, settings) {
  const dependencies = profile.manifest.dependencies
  if (dependencies === null || typeof dependencies !== 'object' || Array.isArray(dependencies)) return []
  const packages = []
  for (const [name, spec] of Object.entries(dependencies)) {
    if (name === INSTALLER_PACKAGE || !name.startsWith('dk-dsh-')) continue
    if (typeof spec !== 'string' || !spec.startsWith('file:') || !/\.tgz$/i.test(spec)) continue
    const facts = await trackingPackage(profile, name, settings)
    if (facts !== undefined) packages.push(facts)
  }
  return packages
}

/** @param {any} record @param {any} current @returns {boolean} Whether the recorded local install is still present. */
function trackingLocalMatches(record, current) {
  const local = record?.local
  if (local === undefined || current === undefined) return false
  return local.spec === current.spec
    && resolve(local.path) === resolve(current.path)
    && local.digest === current.digest
    && local.version === current.version
}

/** @param {unknown} value @returns {string | undefined} Safe package-relative manifest entry. */
function trackingEntryPath(value) {
  if (typeof value !== 'string') return undefined
  const path = value.trim().replace(/^\.\//, '')
  if (path.length === 0 || isAbsolute(path) || path === '..' || path.startsWith(`..${sep}`)) return undefined
  const normalized = normalize(path)
  return normalized.startsWith('..') ? undefined : normalized.split(sep).join('/')
}

/** @param {unknown} value @param {Set<string>} paths @returns {void} */
function collectExportEntries(value, paths) {
  if (typeof value === 'string') {
    if (!value.includes('*') && value.startsWith('./')) {
      const entry = trackingEntryPath(value)
      if (entry !== undefined) paths.add(entry)
    }
    return
  }
  if (Array.isArray(value)) {
    for (const item of value) collectExportEntries(item, paths)
    return
  }
  if (value === null || typeof value !== 'object') return
  for (const item of Object.values(value)) collectExportEntries(item, paths)
}

/**
 * Manifest-declared runtime entries, falling back to npm's implicit index.js.
 * @param {any} manifest - Package manifest.
 * @returns {string[]} Package-relative candidates.
 */
function trackingEntryPaths(manifest) {
  const paths = new Set()
  for (const value of [manifest?.main, manifest?.module, manifest?.browser]) {
    const entry = trackingEntryPath(value)
    if (entry !== undefined) paths.add(entry)
  }
  collectExportEntries(manifest?.exports, paths)
  if (paths.size === 0) paths.add('index.js')
  return [...paths]
}

/**
 * Verify that a tree or tarball listing contains one declared entry.
 * @param {any} manifest - Package manifest.
 * @param {(path: string) => boolean} hasFile - Exact file check.
 * @param {(path: string) => boolean} hasDirectory - Directory prefix check.
 * @returns {boolean} Whether an entry is present.
 */
function trackingEntryExists(manifest, hasFile, hasDirectory) {
  return trackingEntryPaths(manifest).some((path) => hasFile(path) || hasDirectory(path))
}

function needsBuildHint(manifest, repo, settings) {
  const scripts = manifest.scripts ?? {}
  return Boolean(scripts.build && !scripts.prepack && !scripts.prepare
    && !repo.buildCommand?.trim() && !settings.defaultBuildCommand?.trim())
}

// Only check declared runtime faces. A patch-only bundle needs no index.js,
// and an icon, locale or type declaration cannot satisfy a runtime export.
function validateRuntimeEntries(manifest, entries) {
  const exports = manifest.exports
  const subpaths = exports && Object.keys(exports).some(key => key.startsWith('.'))
  const root = subpaths ? exports['.'] : exports
  const missing = []
  function check(target, conditions, legacy = false) {
    if (Array.isArray(target)) target = target.find(item => item != null)
    if (target && typeof target === 'object') {
      const key = Object.keys(target).find(key => conditions.includes(key))
      if (key) check(target[key], conditions)
      return
    }
    const path = trackingEntryPath(target)
    if (!path || path.includes('*')) return
    const candidates = legacy ? [path, `${path}.js`, `${path}/index.js`] : [path]
    if (!candidates.some(file => entries.has(`package/${file}`))) missing.push(path)
  }
  const host = ['node', 'import', 'default', 'node-addons', 'module-sync']
  if (root != null) check(root, host)
  else if (exports == null && manifest.main) check(manifest.main, host, true)
  if (subpaths && exports['./client'] != null) check(exports['./client'], ['browser', 'import', 'default'])
  if (missing.length) throw new OperationError('missing-runtime-entry', missing.join(', '))
}

/**
 * Whether the profile now declares the freshly packed tarball. This is the
 * package-saved fact; whether it is effective is verified separately.
 * @param {any} profile @param {string} packageName @param {string} tarball
 * @returns {Promise<boolean>} Saved state.
 */
async function savedTrackingPackage(profile, packageName, tarball) {
  try {
    const spec = dependencySpec(profile.manifest, packageName)
    return typeof spec === 'string' && dependencyPath(spec, profile.dir) === resolve(tarball)
  } catch {
    return false
  }
}

/**
 * Download one exact GitHub commit through `api.github.com`, verify every blob
 * against the commit tree, rebuild the tree in a temporary directory and pack
 * it offline. No git, raw.githubusercontent or codeload endpoint is used;
 * verified blobs stay in the shared cache so a retry skips them, and npm
 * lifecycle scripts never run.
 * @param {{
 *   fetchGitHub: typeof fetch,
 *   repository: string,
 *   sha: string,
 *   packageName: string,
 *   version: string,
 *   settings: any,
 *   blobDir: string,
 *   remoteBranch?: boolean,
 * }} options - Commit and packaging options.
 * @returns {Promise<Record<string, any>>} Successful npm pack result.
 */
async function packGithubCommit({ fetchGitHub, repository, sha, packageName, version, settings, blobDir, remoteBranch = false, job }) {
  const timeoutMs = Math.max(15000, settings.gitTimeoutMs * 3)
  let temporary
  try {
    const entries = await readTrackingTree(fetchGitHub, repository, sha, timeoutMs, { signal: job?.controller.signal })
    if (!entries.some((entry) => entry.path === 'package.json')) {
      throw new TrackingError('tracking-manifest-mismatch', 'the commit has no root package.json')
    }
    await downloadTrackingBlobs(fetchGitHub, repository, entries, blobDir, timeoutMs, {
      retryNetwork: remoteBranch, signal: job?.controller.signal,
      onProgress: (done, total) => { if (job) Object.assign(job, { done, total }) },
    })
    job?.controller.signal.throwIfAborted()
    if (job) Object.assign(job, { phase: 'packing', cancellable: false })
    temporary = await mkdtemp(join(tmpdir(), 'dki-github-'))
    await materializeTrackingTree(entries, blobDir, temporary)
    const manifestResult = await readJson(join(temporary, 'package.json'))
    if (!manifestResult.ok) {
      throw new TrackingError('tracking-manifest-mismatch', 'the materialized commit has no readable package.json')
    }
    const manifest = manifestResult.value
    if (manifest?.name !== packageName || manifest?.version !== version) {
      throw new TrackingError(
        'tracking-manifest-mismatch',
        `the commit declares ${manifest?.name ?? 'no package'} ${manifest?.version ?? ''}, expected ${packageName} ${version}`,
      )
    }
    const patches = bundlePatchFiles(manifest)
    const treePaths = new Set(entries.map((entry) => entry.path))
    for (const patch of patches) {
      if (!treePaths.has(patch)) throw new TrackingError('tracking-bundle-invalid', `the commit does not include ${patch}`)
    }
    if (!trackingEntryExists(manifest, (path) => treePaths.has(path), (path) => entries.some((entry) => entry.path.startsWith(`${path}/`)))) {
      if (remoteBranch && manifest.scripts?.build) throw new OperationError('api-build-required', 'The snapshot lacks a declared entry. Use Git with a build command or a prebuilt tarball.')
      throw new TrackingError('tracking-entry-missing', 'the commit does not include a declared package entry')
    }

    const archiveRoot = resolve(expandHome(settings.archiveRoot))
    const directory = await uniqueArchiveDirectory(packageName, archiveRoot)
    // Keep provenance with the installed package, not a separate, potentially stale registry.
    const selfUpdate = packageName === INSTALLER_PACKAGE && repository === INSTALLER_REPOSITORY
    if (selfUpdate) {
      await writeFile(join(temporary, 'package.json'), JSON.stringify({ ...manifest, dshInstallerCommit: sha }, null, 2))
    }
    // API installs never run a build command, including the configured default.
    const packed = await packRepo(
      { dir: temporary, buildCommand: '' },
      { ...settings, defaultBuildCommand: '' },
      { archiveRoot, directoryName: basename(directory) },
      { ignoreScripts: true },
    )
    if (!packed.ok) throw new OperationError(packed.reason, packed.detail ?? packed.output)
    if (packed.manifest?.name !== packageName || packed.manifest?.version !== version) {
      throw new OperationError('manifest-mismatch', 'the packed package does not match the checked name and version')
    }
    if (selfUpdate && packed.manifest.dshInstallerCommit !== sha) {
      throw new OperationError('manifest-mismatch', 'the packed Installer revision does not match the checked commit')
    }
    const archivePatches = bundlePatchFiles(packed.manifest)
    const listing = await listTarballEntries(packed.tarball, settings.commandTimeoutMs)
    if (!listing.ok) throw new OperationError(listing.reason, listing.detail)
    for (const patch of archivePatches) {
      if (!listing.entries.has(`package/${patch.split(sep).join('/')}`)) {
        throw new OperationError('not-bundle', `the packed archive does not include ${patch}`)
      }
    }
    validateRuntimeEntries(packed.manifest, listing.entries)
    const archiveEntries = [...listing.entries]
    if (!trackingEntryExists(
      packed.manifest,
      (path) => listing.entries.has(`package/${path.split(sep).join('/')}`),
      (path) => archiveEntries.some((entry) => entry.startsWith(`package/${path.split(sep).join('/')}/`)),
    )) {
      throw new OperationError('not-bundle', 'the packed archive does not include a declared package entry')
    }
    return packed
  } catch (error) {
    if (error instanceof TrackingError) {
      throw new OperationError(
        isCertificateFailure(error) ? CERTIFICATE_REASON : error.code,
        error.resetAt === undefined ? error.detail : `${error.detail}. GitHub allows requests again at ${error.resetAt}`,
      )
    }
    throw error
  } finally {
    await removeTrackingTree(temporary)
  }
}

/**
 * Cache root for verified Git blobs. The registry path is authoritative; a
 * store mock or embedder without one falls back to the real DSH home.
 * @param {any} store - Registry store.
 * @returns {string} Shared blob cache directory.
 */
function githubCacheRoot(store) {
  return trackingCacheRoot(
    typeof store?.path === 'string' && store.path.length > 0 ? store.path : registryPath(),
  )
}

/**
 * Resolve a user-supplied local source path and require it to be absolute.
 * @param {string} value - Path text.
 * @returns {string} Expanded absolute path.
 */
function localPath(value) {
  const expanded = expandHome(value)
  if (!isAbsolute(expanded)) {
    throw new OperationError('invalid-request', 'a local source must be an absolute path')
  }
  return resolve(expanded)
}

/**
 * Operations exposed to the page.
 * @param {{ logger?: { warn?: (message: string) => void } }} ctx - Host context.
 * @param {any} store - Registry store.
 * @param {{ fetchInstaller?: typeof fetch, fetchGitHub?: typeof fetch, githubAuth?: () => Promise<any> }} [transport] - Network transports and auth status.
 * @returns {Record<string, any>} Operations.
 */
export function createOperations(ctx, store, {
  fetchInstaller,
  fetchGitHub,
  githubAuth,
} = {}) {
  // Missing transports use the GitHub-aware default; an injected transport is
  // never wrapped implicitly, so tests and embedders keep exact control.
  if (fetchInstaller === undefined || fetchGitHub === undefined || githubAuth === undefined) {
    const defaultAuth = createGithubAuth()
    fetchInstaller ??= defaultAuth.fetch
    fetchGitHub ??= defaultAuth.fetch
    githubAuth ??= defaultAuth.status
  }
  const busy = new Set()
  const profileDir = resolve(profileDirectory(ctx))
  const running = { version: INSTALLER_VERSION, ...(INSTALLER_COMMIT && { commit: INSTALLER_COMMIT }) }
  let installer = { ...running, status: 'unchecked' }
  let checkedSource
  let stagedCommit
  let lastInstall
  let checkingRepos = false

  // Status never carries the token. A broken resolver reports anonymous access
  // instead of making the page unavailable.
  const authStatus = async () => {
    try {
      // Re-project through the public shape so a custom status resolver can
      // never serialize a token or an unexpected field to the page.
      return publicGithubAuth(await githubAuth())
    } catch {
      return anonymousGithubAuth()
    }
  }

  const lock = (exclusive, run, signal) => async (...args) => {
    const state = await acquireOperationLock(profileDir, exclusive, signal)
    try {
      return await run(...args)
    } finally {
      state.active -= 1
      if (exclusive) state.exclusiveActive = false
      pumpOperationQueue(profileDir, state)
    }
  }
  const mutation = (run) => lock(false, run)
  const exclusiveMutation = (run) => lock(true, run)

  const setInstaller = (status, extra) => (installer = {
    ...running, status, ...extra,
    ...(lastInstall === undefined ? {} : { lastUpdate: lastInstall }),
  })

  // Use both the running version and the profile's on-disk version as lower bounds:
  // the manager can save an update without reloading this Host until a restart.
  const installerSource = async () => {
    const result = await readJson(join(profileDir, 'node_modules', INSTALLER_PACKAGE, 'package.json'))
    if (result.ok ? result.value?.name !== INSTALLER_PACKAGE : result.reason !== 'no-manifest') {
      throw new Error('could not read the saved Installer manifest')
    }
    const saved = result.ok ? result.value : null
    const version = saved ? saved.version : running.version
    const commit = saved ? saved.dshInstallerCommit : running.commit
    return { version, commit: isFullCommit(commit) ? commit : undefined, tarball: store.settings().installerTarball?.trim() || '' }
  }

  const assessInstaller = async (source, candidate) => {
    const order = Math.min(...[running.version, source.version, lastInstall?.targetVersion ?? running.version]
      .map((version) => compareVersions(candidate.version, version)))
    if (order > 0) return { status: 'update-available', candidate }
    const info = { upstream: candidate, saved: { version: source.version, commit: source.commit } }
    if (order < 0) return { ...info, status: 'older' }
    if (source.tarball) return { ...info, status: 'custom-source' }
    if (lastInstall && (source.version !== lastInstall.targetVersion || source.commit !== stagedCommit)) {
      return { ...info, status: 'current' }
    }
    if (compareVersions(source.version, candidate.version) !== 0) return { ...info, status: 'current' }
    if (!source.commit) return { ...info, status: 'unknown', candidate }
    if (source.commit === candidate.commit) return { ...info, status: 'current' }
    const relation = await compareInstallerCommits(fetchInstaller, source.commit, candidate.commit)
    return relation === 'ahead' ? { ...info, status: 'new-commit', candidate } : { ...info, status: relation }
  }

  const checkInstaller = mutation(async () => {
    if (installer.status === 'checking') throw new OperationError('busy')
    setInstaller('checking')
    try {
      const { commit, manifest } = await readUpstreamInstaller(fetchInstaller)
      bundlePatchFiles(manifest)
      checkedSource = await installerSource()
      const { status, ...extra } = await assessInstaller(checkedSource, { version: manifest.version, commit })
      setInstaller(status, extra)
    } catch (error) {
      const detail = String(error?.detail ?? error?.message ?? error).slice(-1000)
      setInstaller('check-error', {
        detail,
        ...(isCertificateFailure(error) ? { reason: CERTIFICATE_REASON } : {}),
      })
    }
    return { installer }
  })

  const updateInstaller = exclusiveMutation(async (commit, syncUnknown = false) => {
    if (!isFullCommit(commit)) throw new OperationError('invalid-request', 'a full commit is required')
    const candidate = installer.candidate
    if (candidate?.commit !== commit || (installer.status === 'unknown' && syncUnknown !== true)) throw new OperationError('installer-check-required')
    setInstaller('installing')
    try {
      const assertUnchanged = async () => {
        const source = await installerSource()
        if (source.version !== checkedSource.version || source.commit !== checkedSource.commit || source.tarball !== checkedSource.tarball) {
          throw new OperationError('installer-check-required')
        }
      }
      await assertUnchanged()
      const manager = ctx.get?.('pluginManager')
      if (typeof manager?.installBundle !== 'function') throw new OperationError('no-plugin-manager')
      const spec = await installerInstallSpec(
        store.settings(),
        candidate,
        fetchInstaller,
        githubCacheRoot(store),
      )
      await assertUnchanged()
      const result = await manager.installBundle(spec, {
        expected: { name: INSTALLER_PACKAGE, version: candidate.version }, enabled: true,
      })
      if (!['applied', 'restart-required', 'overridden'].includes(result?.application) || result?.error !== undefined) {
        const diagnostic = result?.error?.diagnostic ?? result?.error?.code ?? result?.packageResult?.output
        const detail = [diagnostic, result?.pendingBuilds?.join(', ')].filter(Boolean).join('\n').slice(-6000)
        if (result?.stage === 'enable' && result.version === candidate.version) {
          // Package installation succeeded, but DSH could not enable it.
          lastInstall = { status: 'enable-failed', targetVersion: candidate.version, detail }
        }
        throw new OperationError(result?.pendingBuilds?.length ? 'installer-build-approval' : 'install-failed', detail)
      }
      stagedCommit = checkedSource.tarball ? undefined : commit
      lastInstall = { status: result.application, targetVersion: candidate.version }
      return { installer: setInstaller('current') }
    } catch (error) {
      setInstaller('unchecked')
      if (error instanceof OperationError) throw error
      const detail = String(error?.message ?? error).slice(-6000)
      throw new OperationError(isCertificateFailure(error) ? CERTIFICATE_REASON : 'install-failed', detail)
    }
  })

  const settle = async (repo, extra = {}) => {
    const profile = await readProfile(ctx)
    return { repo, profile: { name: profile.name, dir: profile.dir }, ...extra }
  }

  /**
   * The page's view of tracking progress for one installed package. A local
   * dependency that changed since registration overrides the stored check so
   * the stale candidate is never shown or installed.
   * @param {any | undefined} record - Stored tracking record.
   * @param {any} current - Current local package facts.
   * @returns {Record<string, any> | undefined} Tracking view.
   */
  function trackingView(record, current) {
    if (record === undefined) return undefined
    const localChanged = !trackingLocalMatches(record, current)
    let lastCheck = record.lastCheck ?? { status: 'not-checked' }
    let candidate = record.candidate
    if (localChanged) {
      lastCheck = { ...lastCheck, status: 'local-source-changed' }
      candidate = undefined
    }
    return {
      id: record.id,
      repository: record.repository,
      branch: record.branch,
      registeredAt: record.registeredAt,
      lastCheck,
      candidate,
      lastInstall: record.lastInstall,
      localChanged,
      restartPending: record.lastInstall?.application === 'restart-required'
        && record.lastInstall?.hostRun === HOST_RUN,
    }
  }

  /** @returns {Promise<{ profile: { name: string, dir: string }, items: any[], githubAuth: any }>} Installed plugins and their tracking records. */
  async function trackingSnapshot() {
    const profile = await readProfile(ctx)
    const settings = store.settings()
    const packages = await installedTrackingPackages(profile, settings)
    const items = []
    for (const current of packages) {
      const record = store.findTracking(resolve(profile.dir), current.packageName)
      items.push({
        packageName: current.packageName,
        version: current.version,
        spec: current.spec,
        path: current.path,
        enabled: current.enabled,
        suggestedRepository: githubRepository(current.manifest.repository),
        tracking: trackingView(record, current),
      })
    }
    return { profile: { name: profile.name, dir: profile.dir }, items, githubAuth: await authStatus() }
  }

  /**
   * Save a user-confirmed upstream source for an installed local-tgz bundle.
   * This is deliberately offline: no request, dependency edit, or enable touch.
   * @param {any} input - `packageName`, `repository` and `branch`.
   * @returns {Promise<any>} Tracking snapshot.
   */
  async function trackingRegister(input) {
    const packageName = typeof input?.packageName === 'string' ? input.packageName.trim() : ''
    if (packageName.length === 0) throw new OperationError('invalid-request', 'packageName is required')
    const settings = store.settings()
    const profile = await readProfile(ctx)
    const current = await trackingPackage(profile, packageName, settings)
    if (current === undefined) {
      throw new OperationError('tracking-not-installed', `${packageName} is not installed directly from a local .tgz bundle in this profile`)
    }
    const repository = githubRepository(input?.repository)
    if (repository === undefined) {
      throw new OperationError('invalid-request', 'a public GitHub repository as owner/repo is required')
    }
    const branch = branchName(input?.branch) ?? 'main'
    const profileDir = resolve(profile.dir)
    const local = {
      spec: current.spec,
      path: current.path,
      digest: current.digest,
      version: current.version,
      enabled: current.enabled,
    }
    const existing = store.findTracking(profileDir, packageName)
    if (existing === undefined) {
      await store.addTracking({
        id: randomUUID(),
        profileDir,
        packageName,
        repository,
        branch,
        registeredAt: new Date().toISOString(),
        local,
      })
    } else {
      const sourceChanged = existing.repository !== repository || existing.branch !== branch
      const localChanged = !trackingLocalMatches(existing, current)
      const patch = { repository, branch, local }
      if (sourceChanged) {
        Object.assign(patch, { candidate: undefined, lastCheck: undefined, lastInstall: undefined })
      } else if (localChanged) {
        patch.candidate = undefined
        patch.lastCheck = undefined
      }
      await store.updateTracking(existing.id, patch)
    }
    return trackingSnapshot()
  }

  /**
   * Resolve the registered branch and compare its root manifest with the local
   * install. A failed or rate-limited request clears any earlier candidate.
   * @param {string} packageName - Installed package.
   * @returns {Promise<any>} Tracking snapshot.
   */
  async function trackingCheck(packageName) {
    if (typeof packageName !== 'string' || packageName.trim().length === 0) {
      throw new OperationError('invalid-request', 'packageName is required')
    }
    const settings = store.settings()
    const profile = await readProfile(ctx)
    const profileDir = resolve(profile.dir)
    const record = store.findTracking(profileDir, packageName)
    if (record === undefined) throw new OperationError('tracking-not-registered', packageName)
    const current = await trackingPackage(profile, packageName, settings)
    if (current === undefined) {
      const fresh = store.findTracking(profileDir, packageName)
      if (fresh?.id === record.id && fresh.repository === record.repository && fresh.branch === record.branch) {
        await store.updateTracking(record.id, {
          candidate: undefined,
          lastCheck: {
            at: new Date().toISOString(),
            status: 'not-installed',
            error: `${packageName} is not installed directly from a local .tgz bundle in this profile`,
          },
        })
      }
      return trackingSnapshot()
    }
    const localChanged = !trackingLocalMatches(record, current)
    const timeoutMs = Math.max(15000, settings.gitTimeoutMs * 3)
    // A check spends time on the network. Never write its result over a
    // registration that changed the source or the confirmed local archive.
    const stillCurrent = () => {
      const fresh = store.findTracking(profileDir, packageName)
      if (fresh === undefined || fresh.id !== record.id
        || fresh.repository !== record.repository || fresh.branch !== record.branch
        || fresh.local === undefined || record.local === undefined) return false
      return fresh.local.spec === record.local.spec
        && resolve(fresh.local.path) === resolve(record.local.path)
        && fresh.local.digest === record.local.digest
        && fresh.local.version === record.local.version
        && fresh.local.enabled === record.local.enabled
    }
    try {
      const sha = await resolveTrackingBranch(fetchGitHub, record.repository, record.branch, timeoutMs)
      const manifest = await readTrackingManifest(fetchGitHub, record.repository, sha, timeoutMs)
      if (manifest?.name !== packageName) {
        throw new TrackingError('tracking-manifest-mismatch', `the root package.json declares ${manifest?.name ?? 'no package'}, expected ${packageName}`)
      }
      const version = typeof manifest.version === 'string' ? manifest.version.trim() : ''
      if (version.length === 0) throw new TrackingError('tracking-version-invalid', `${packageName}@${sha} has no version`)
      let order
      try {
        order = compareVersions(version, current.version)
      } catch {
        throw new TrackingError('tracking-version-invalid', `cannot compare ${version} with installed ${current.version}`)
      }
      let status
      let candidate
      if (localChanged) {
        status = 'local-source-changed'
      } else if (order > 0) {
        status = 'update-available'
        candidate = { sha, version }
      } else if (order < 0) {
        status = 'upstream-older'
      } else if (record.lastInstall?.sha === sha) {
        status = 'same-commit'
      } else if (record.lastInstall?.sha !== undefined) {
        status = 'same-version-different-commit'
      } else {
        status = 'same-version-unverified'
      }
      if (stillCurrent()) {
        await store.updateTracking(record.id, {
          lastCheck: { at: new Date().toISOString(), status, sha, version },
          candidate,
        })
      }
    } catch (error) {
      if (!(error instanceof TrackingError)) throw error
      if (stillCurrent()) {
        const status = error.code === 'rate-limited' ? 'rate-limited' : 'check-error'
        await store.updateTracking(record.id, {
          candidate: undefined,
          lastCheck: {
            at: new Date().toISOString(),
            status,
            error: error.detail ?? error.message,
            ...(error.resetAt === undefined ? {} : { rateLimitReset: error.resetAt }),
          },
        })
      }
    }
    return trackingSnapshot()
  }

  /**
   * Install one checked SHA from api.github.com. The branch is not resolved
   * again, no git/raw/codeload endpoint is used, blobs are verified and cached,
   * and the package is packed offline without lifecycle scripts.
   * @param {string} packageName - Installed package.
   * @param {string} sha - Candidate commit confirmed by the page.
   * @returns {Promise<any>} Snapshot plus separate saved/effective facts.
   */
  async function trackingInstall(packageName, sha) {
    if (typeof packageName !== 'string' || packageName.trim().length === 0) {
      throw new OperationError('invalid-request', 'packageName is required')
    }
    if (!isFullCommit(sha)) throw new OperationError('invalid-request', 'a full commit is required')
    const settings = store.settings()
    const profile = await readProfile(ctx)
    requireProfileLock(profile)
    const profileDir = resolve(profile.dir)
    const record = store.findTracking(profileDir, packageName)
    if (record === undefined) throw new OperationError('tracking-not-registered', packageName)
    const current = await trackingPackage(profile, packageName, settings)
    if (current === undefined) {
      await store.updateTracking(record.id, { candidate: undefined })
      throw new OperationError('tracking-not-installed', packageName)
    }
    if (!trackingLocalMatches(record, current)) {
      await store.updateTracking(record.id, { candidate: undefined })
      throw new OperationError('tracking-local-changed', packageName)
    }
    if (record.candidate?.sha !== sha) throw new OperationError('tracking-check-required', sha)

    const packed = await packGithubCommit({
      fetchGitHub,
      repository: record.repository,
      sha,
      packageName,
      version: record.candidate.version,
      settings,
      blobDir: githubCacheRoot(store),
    })

    // Packaging may take a while; the confirmed local dependency must still be
    // the same archive before the profile is touched.
    const beforeInstall = await readProfile(ctx)
    requireProfileLock(beforeInstall)
    const target = await trackingPackage(beforeInstall, packageName, settings)
    if (!trackingLocalMatches(record, target)) {
      await store.updateTracking(record.id, { candidate: undefined })
      throw new OperationError('tracking-local-changed', packageName)
    }
    const enabled = target.enabled
    const manager = ctx.get?.('pluginManager')
    if (typeof manager?.installBundle !== 'function') throw new OperationError('no-plugin-manager', 'pluginManager service is not available')

    let result
    let failure
    try {
      result = await manager.installBundle(`file:${packed.tarball}`, {
        enabled,
        expected: { name: packageName, version: record.candidate.version },
      })
    } catch (error) {
      failure = error
    }
    const after = await readProfile(ctx).catch(() => undefined)
    const saved = after === undefined
      ? false
      : await savedTrackingPackage(after, packageName, packed.tarball)
    let application = typeof result?.application === 'string' ? result.application : undefined
    let detail
    let effective = 'failed'
    if (failure !== undefined) {
      detail = String(failure?.message ?? failure).slice(-6000)
    } else if (rejectedByManager(result)) {
      detail = managerFailureDetail(result)
      application ??= 'failed'
    } else if (!saved) {
      detail = 'the plugin manager reported success, but the new package is not saved in the profile'
    } else {
      try {
        await verifyPackagedInstall(ctx, packed, [])
        effective = application === 'restart-required' ? 'restart-required' : 'applied'
      } catch (error) {
        detail = String(error instanceof OperationError ? error.detail ?? error.code : error?.message ?? error).slice(-6000)
      }
    }
    if (saved) {
      const currentAfter = after === undefined ? undefined : await trackingPackage(after, packageName, settings)
      const at = new Date().toISOString()
      const lastInstall = {
        at,
        sha,
        version: record.candidate.version,
        tarball: packed.tarball,
        application: application ?? 'failed',
        ...(result?.restartReason === undefined ? {} : { restartReason: result.restartReason }),
        hostRun: HOST_RUN,
        saved: true,
        enabled,
      }
      const patch = {
        lastInstall,
        candidate: undefined,
        lastCheck: { at, status: 'same-commit', sha, version: record.candidate.version },
      }
      if (currentAfter !== undefined) {
        patch.local = {
          spec: currentAfter.spec,
          path: currentAfter.path,
          digest: currentAfter.digest,
          version: currentAfter.version,
          enabled: currentAfter.enabled,
        }
      }
      await store.updateTracking(record.id, patch)
    }
    const snapshot = await trackingSnapshot()
    return {
      ...snapshot,
      saved,
      effective,
      application,
      ...(result?.restartReason === undefined ? {} : { restartReason: result.restartReason }),
      ...(detail === undefined ? {} : { detail }),
    }
  }

  /**
   * Register a remote URL or a local git working tree. Remote entries keep the
   * URL and selected branch; local entries keep an absolute, realpath-resolved
   * path and the selected local branch. Existing tarball entries remain
   * readable, but a tarball is no longer a registration source.
   * @param {any} input - Registration request.
   * @returns {Promise<any>} Registered entry.
   */
  async function register(input) {
    const settings = store.settings()
    const rawPath = typeof input.path === 'string' ? input.path.trim() : ''
    const rawUrl = typeof input.url === 'string' ? input.url.trim() : ''
    const requested = typeof input.source === 'string' ? input.source : undefined
    if (requested === 'tgz') {
      throw new OperationError('invalid-request', 'a .tgz archive is not a registration source; register a git repository instead')
    }
    let source
    if (requested === 'local-git') source = 'local-git'
    else if (requested === 'git') source = 'git'
    else if (rawPath.length > 0) source = 'local-git'
    else source = 'git'
    const buildCommand = typeof input.buildCommand === 'string' ? input.buildCommand.trim() : ''

    if (source === 'git') {

      if (rawUrl.length === 0) {
        throw new OperationError('invalid-request', 'a git URL or an absolute local path is required')
      }
      const urlValue = rawUrl
      const requestedBranch = typeof input.branch === 'string' && input.branch.trim().length > 0
        ? input.branch.trim()
        : 'main'
      const branch = branchName(requestedBranch)
      if (branch === undefined) {
        throw new OperationError('invalid-request', 'the branch name contains unsupported characters')
      }

      const { bundle, cloned, apiCommit } = await withRemote(urlValue, settings, async () => {
        await requireGit(settings.gitTimeoutMs, settings)
        const root = resolve(expandHome(settings.checkoutRoot))
        await mkdir(root, { recursive: true, mode: 0o700 })
        const dir = cachePath(urlValue, settings.checkoutRoot)
        let cloned = false
        const existing = await checkoutInfo(dir, settings.gitTimeoutMs, undefined, settings)
        if (existing.ok) {
          if (!sameRemote(existing.remote, urlValue)) {
            throw new OperationError('clone-failed', `${dir} already tracks ${existing.remote || 'another remote'}`)
          }
        } else if (existing.reason === 'missing-path') {
          const clonedResult = await cloneRepo(urlValue, dir, settings.commandTimeoutMs, settings)
          if (!clonedResult.ok) {
            await rm(dir, { recursive: true, force: true })
            throw commandFailure(clonedResult, clonedResult.timedOut ? 'timeout' : 'clone-failed')
          }
          cloned = true
        } else {
          throw new OperationError(existing.reason, existing.detail)
        }

        const fetched = await fetchBranch(dir, branch, settings.gitTimeoutMs * 3, settings, urlValue)
        if (!fetched.ok) throw commandFailure(fetched, fetched.timedOut ? 'timeout' : 'fetch-failed')
        const moved = await checkoutRemote(dir, branch, settings.gitTimeoutMs, settings)
        if (!moved.ok) throw commandFailure(moved, moved.timedOut ? 'timeout' : 'branch-missing')

        const bundle = await readBundle(dir)
        return { bundle, cloned }
      }, async repository => {
        const timeout = settings.gitTimeoutMs * 3
        const apiCommit = await resolveTrackingBranch(fetchGitHub, repository, branch, timeout)
        const manifest = await readTrackingManifest(fetchGitHub, repository, apiCommit, timeout)
        if (!manifest?.name?.trim() || !manifest?.version?.trim()) throw new OperationError('no-manifest')
        const paths = new Set((await readTrackingTree(fetchGitHub, repository, apiCommit, timeout)).map(entry => entry.path))
        for (const patch of bundlePatchFiles(manifest)) if (!paths.has(patch)) throw new OperationError('not-bundle', patch)
        return { bundle: { manifest }, cloned: false, apiCommit }
      })
      const duplicate = store.repos().find((repo) => repo.packageName === bundle.manifest.name)
      if (duplicate !== undefined) {
        throw new OperationError('duplicate', `${bundle.manifest.name} is already registered (${entryLabel(duplicate)})`)
      }

      const repo = {
        id: randomUUID(),
        packageName: bundle.manifest.name,
        name: bundle.manifest.name,
        source: 'git',
        url: urlValue,
        ...(apiCommit ? { lastCheck: { at: new Date().toISOString(), apiCommit } } : {}),
        branch,
        buildCommand,
        addedAt: new Date().toISOString(),
      }
      await store.add(repo)
      return settle(await inspect(store, repo, ctx), { cloned })
    }

    const localInput = rawPath.length > 0 ? rawPath : rawUrl
    if (localInput.length === 0) {
      throw new OperationError('invalid-request', 'a git URL or an absolute local path is required')
    }
    const expanded = localPath(localInput)
    let resolved
    try {
      resolved = await realpath(expanded)
    } catch (error) {
      throw new OperationError(
        error?.code === 'ENOENT' ? 'missing-path' : 'operation-error',
        `${expanded}: ${error instanceof Error ? error.message : String(error)}`,
      )
    }

    await requireGit(settings.gitTimeoutMs, settings)
    const info = await checkoutInfo(resolved, settings.gitTimeoutMs, undefined, settings)
    if (!info.ok) throw new OperationError(info.reason, info.detail)
    const requestedBranch = typeof input.branch === 'string' && input.branch.trim().length > 0
      ? input.branch.trim()
      : ''
    if (requestedBranch.length > 0 && branchName(requestedBranch) === undefined) {
      throw new OperationError('invalid-request', 'the branch name contains unsupported characters')
    }
    const branch = branchName(requestedBranch)
      ?? (info.branch !== 'HEAD' ? branchName(info.branch) : undefined)
    if (branch === undefined) {
      throw new OperationError('branch-missing', 'select an existing local branch before registering this repository')
    }
    const tip = await localBranchTip(resolved, branch, settings.gitTimeoutMs)
    if (!tip.ok) throw new OperationError('branch-missing', tip.detail)
    const bundle = await readCommitBundle(resolved, tip.commit, settings.gitTimeoutMs)
    const duplicate = store.repos().find((repo) => repo.packageName === bundle.manifest.name)
    if (duplicate !== undefined) {
      throw new OperationError('duplicate', `${bundle.manifest.name} is already registered (${entryLabel(duplicate)})`)
    }
    const repo = {
      id: randomUUID(),
      packageName: bundle.manifest.name,
      name: bundle.manifest.name,
      source: 'local-git',
      path: resolved,
      branch,
      buildCommand,
      addedAt: new Date().toISOString(),
    }
    await store.add(repo)
    return settle(await inspect(store, repo, ctx), { cloned: false })
  }

  const jobs = new Map()
  async function prepareApi(repo, settings, repository, batch, job) {
    const signal = job.controller.signal
    Object.assign(job, { phase: 'downloading', cancellable: true })
    const timeout = settings.gitTimeoutMs * 3
    const commit = await resolveTrackingBranch(fetchGitHub, repository, repo.branch ?? 'main', timeout, { signal })
    signal.throwIfAborted()
    if (batch && repo.lastInstall?.commit === commit) return { status: 'current', commit }
    const manifest = await readTrackingManifest(fetchGitHub, repository, commit, timeout, { signal })
    signal.throwIfAborted()
    if (manifest?.name !== repo.packageName || !manifest.version) throw new OperationError('manifest-mismatch')
    // A prepack hook is optional for a prebuilt snapshot. Never execute it:
    // packGithubCommit uses --ignore-scripts and checks the actual tarball.
    if (repo.buildCommand?.trim() || settings.defaultBuildCommand?.trim() || manifest.scripts?.prepare) {
      throw new OperationError('api-build-required', 'GitHub API snapshots cannot run configured build or prepare commands. Use Git or a prebuilt tarball.')
    }
    const packed = await packGithubCommit({ fetchGitHub, repository, sha: commit, packageName: repo.packageName,
      remoteBranch: true, version: manifest.version, settings, blobDir: githubCacheRoot(store), job })
    return { packed, commit, apiCommit: commit }
  }

  // Only immutable API snapshots may be prepared outside the profile lock.
  // Git checkouts, builds, link confirmation, rollback and writes stay exclusive.
  async function runInstall(id, options) {
    if (typeof id !== 'string' || !id) throw new OperationError('invalid-request')
    const repo = store.find(id)
    if (!repo) throw new OperationError('not-found')
    if (repo.packageName === INSTALLER_PACKAGE) throw new OperationError('operation-error')
    const settings = store.settings()
    const parallel = sourceOf(repo) === 'git' && settings.githubMode === 'api' && remoteApi(repo.url, settings)
    const previous = jobs.get(id)
    if (previous?.controller && parallel) throw new OperationError('busy')
    const job = { id, repoId: id, packageName: repo.packageName, phase: 'queued', cancellable: true, controller: new AbortController() }
    if (!previous?.controller) jobs.set(id, job)
    const { signal } = job.controller
    const fingerprint = r => JSON.stringify([r?.url, r?.branch, r?.packageName, r?.source, r?.buildCommand, r?.lastInstall, store.settings()])
    const original = fingerprint(repo)
    try {
      const before = parallel ? await lock(false, async () => {
        const profile = await readProfile(ctx)
        requireProfileLock(profile)
        return profilePackage(profile, repo.packageName)
      }, signal)() : undefined
      signal.throwIfAborted()
      if (before && !options.batch && before.developmentLink !== options.replaceDevelopmentLink) {
        throw new OperationError('development-link-confirmation', before.developmentLink)
      }
      const snapshot = parallel ? await withRemote(repo.url, settings, undefined,
        repository => prepareApi(repo, settings, repository, options.batch, job)) : undefined
      signal.throwIfAborted()
      Object.assign(job, { phase: 'queued', cancellable: true })
      const result = await lock(true, async () => {
        signal.throwIfAborted()
        if (snapshot && fingerprint(store.find(id)) !== original) throw new OperationError('manifest-mismatch', 'Source or settings changed; retry.')
        jobs.set(id, job)
        Object.assign(job, { phase: snapshot ? 'installing' : 'packing', cancellable: false })
        return operations.install(id, { ...options, snapshot, job, before })
      }, signal)()
      if (jobs.get(id) === job) jobs.delete(id)
      return result
    } catch (error) {
      const failure = signal.aborted ? signal.reason : error
      if (!signal.aborted && failure instanceof OperationError) {
        const detail = diagnosticDetail(failure.detail)
        if (detail) job.detail = detail
      }
      Object.assign(job, { phase: signal.aborted ? 'cancelled' : 'failed', cancellable: false, resultId: randomUUID(),
        error: failure instanceof OperationError ? failure.code : 'operation-error' })
      throw failure
    } finally {
      delete job.controller
      // Removal can race a remote download.
      if (jobs.get(id) === job && !store.find(id)) jobs.delete(id)
    }
  }

  const operations = {
    progress: () => ({ jobs: Array.from(jobs.values(), ({ controller, ...status }) => status) }),
    dismiss(id, resultId) {
      // A stale click must not clear a newer retry or its diagnostic.
      if (!resultId || jobs.get(id)?.resultId !== resultId) return { dismissed: false }
      return { dismissed: jobs.delete(id) }
    },
    cancel(id) {
      const job = jobs.get(id)
      if (!job?.cancellable) return { cancelled: false }
      job.controller.abort(new OperationError('cancelled'))
      return { cancelled: true }
    },
    registryPath: store.path,

    async list() {
      const profile = await readProfile(ctx)
      const settings = store.settings()
      const repos = await mapLimit(store.repos(), CHECK_CONCURRENCY, async (repo) => {
        try {
          return await derive(repo, settings, profile)
        } catch (error) {
          return {
            ...repo,
            status: 'error',
            error: error instanceof OperationError ? error.code : 'operation-error',
            errorDetail: error instanceof Error ? error.message : String(error),
          }
        }
      })
      return {
        profile: { name: profile.name, dir: profile.dir },
        registryPath: store.path,
        settings,
        repos,
        installer,
        githubAuth: await authStatus(),
      }
    },

    async trackingList() {
      return trackingSnapshot()
    },

    async trackingRegister(input) {
      return trackingRegister(input)
    },

    async trackingCheck(packageName) {
      return trackingCheck(packageName)
    },

    async trackingInstall(packageName, sha) {
      return trackingInstall(packageName, sha)
    },

    async checkAll(entries = store.repos().filter((repo) => repo.packageName !== INSTALLER_PACKAGE)) {
      const settings = store.settings()
      if (entries.some(entry => needsGit(entry, settings))) await requireGit(settings.gitTimeoutMs, settings)
      // Only remote entries fetch. Entries that share a clone directory must not
      // fetch into it at the same time, so group by directory and keep each
      // group sequential; local git entries are compared with their selected
      // branch tip and tarballs by archive digest.
      const groups = new Map()
      for (const [index, current] of entries.entries()) {
        if (sourceOf(current) !== 'git') continue
        const key = current.url === undefined ? `missing:${index}` : cachePath(current.url, settings.checkoutRoot)
        groups.set(key, [...(groups.get(key) ?? []), index])
      }
      const fetched = new Array(entries.length)
      await mapLimit([...groups.values()], CHECK_CONCURRENCY, async (indices) => {
        for (const index of indices) {
          const current = entries[index]
          try {
            if (current.url === undefined) {
              fetched[index] = { ok: false, error: 'the entry has no git URL' }
              continue
            }
            fetched[index] = await withRemote(current.url, settings, async () => {
              const dir = cachePath(current.url, settings.checkoutRoot)
              // API registrations have no checkout. Query the ref without
              // creating a worktree; installation will clone when needed.
              const fromSnapshot = current.lastCheck?.apiCommit || current.lastCheck?.withoutClone || current.lastCheck?.gitCommit
              if (fromSnapshot && githubRemote(current.url) && await stat(dir).then(() => false, e => e.code === 'ENOENT')) {
                const ref = `refs/heads/${current.branch ?? 'main'}`
                const tip = await git([...githubOptions(current.url, settings), 'ls-remote', '--exit-code', '--', current.url, ref],
                  { timeout: settings.gitTimeoutMs * 3, transport: settings })
                if (!tip.ok) throw commandFailure(tip, tip.timedOut ? 'timeout' : 'fetch-failed')
                const [gitCommit, name] = tip.stdout.trim().split(/\s+/)
                if (!isFullCommit(gitCommit) || name !== ref) throw new OperationError('branch-missing', ref)
                return { ok: true, gitCommit }
              }
              const result = await fetchBranch(dir, current.branch ?? 'main',
                settings.gitTimeoutMs * 3, settings, current.url)
              if (!result.ok) throw commandFailure(result, result.timedOut ? 'timeout' : 'fetch-failed')
              return { ok: true }
            }, async repository => ({ ok: true, apiCommit: await resolveTrackingBranch(fetchGitHub,
              repository, current.branch ?? 'main', settings.gitTimeoutMs * 3) }))
          } catch (error) {
            fetched[index] = { ok: false, error: error?.detail || error?.message || String(error) }
          }
        }
      })
      const repos = []
      for (const [index, current] of entries.entries()) {
        const source = sourceOf(current)
        let repo = current
        const fetchedResult = fetched[index]
        const fetchError = fetchedResult !== undefined && !fetchedResult.ok ? fetchedResult.error : undefined
        const lastCheck = {
          at: new Date().toISOString(),
          ...(fetchedResult?.apiCommit ? { apiCommit: fetchedResult.apiCommit } : {}),
          ...(fetchedResult?.gitCommit ? { gitCommit: fetchedResult.gitCommit } : {}),
          ...(fetchError && source === 'git' && (current.lastCheck?.apiCommit || current.lastCheck?.gitCommit
            || current.lastCheck?.withoutClone || remoteApi(current.url, settings)) ? { withoutClone: true } : {}),
          ...(fetchError === undefined ? {} : {
            error: fetchError,
            ...(isCertificateFailure(fetchError) ? { errorReason: CERTIFICATE_REASON } : {}),
          }),
        }
        try {
          // Local sources never fetch: inspecting them compares the selected
          // branch commit or the archive digest against the recorded install.
          repo = await inspect(store, { ...current, lastCheck }, ctx)
        } catch (error) {
          repo = {
            ...current,
            status: 'error',
            error: error instanceof OperationError ? error.code : 'operation-error',
            errorDetail: error instanceof Error ? error.message : String(error),
          }
        }
        if (fetchError !== undefined) repo.fetchError = fetchError
        if (source === 'local-git' && repo.error === 'branch-missing') {
          lastCheck.error = repo.errorDetail ?? 'the selected local branch no longer exists'
        }
        lastCheck.hasUpdate = repo.updateAvailable === true
        if (source === 'local-git' && typeof repo.dirty === 'boolean') lastCheck.dirty = repo.dirty
        await store.update(current.id, { lastCheck })
        repos.push({ ...repo, lastCheck })
      }
      return { repos, settings: store.settings() }
    },

    register,

    async remove(id) {
      if (typeof id !== 'string' || id.length === 0) throw new OperationError('invalid-request', 'id is required')
      if (!(await store.remove(id))) throw new OperationError('not-found', id)
      if (!jobs.get(id)?.controller) jobs.delete(id)
      return { removed: id }
    },

    async testConnection(input) {
      const settings = networkSettings(input)
      const url = `https://github.com/${INSTALLER_REPOSITORY}.git`
      const timeout = Math.min(store.settings().gitTimeoutMs, 60000)
      const probeApi = async () => ({ api: true, head: await resolveTrackingBranch(fetchGitHub, INSTALLER_REPOSITORY, 'main', timeout) })
      if (settings.githubMode === 'api') return probeApi()
      const cwd = await mkdtemp(join(tmpdir(), 'dki-connect-'))
      try {
        const probe = async (stage, args) => {
          const result = await git([...githubOptions(url, settings), '-c', 'credential.helper=',
            '-c', 'http.https://github.com/.sslVerify=true', ...args], {
            cwd, timeout, transport: settings, env: { GIT_SSL_NO_VERIFY: undefined, GIT_ALLOW_PROTOCOL: 'https' },
          })
          if (!result.ok) {
            const code = result.timedOut ? 'timeout' : isCertificateFailure(result.stderr) ? CERTIFICATE_REASON : 'operation-error'
            throw new OperationError(code, `github.com: ${stage} failed`)
          }
          return result.stdout.trim()
        }
        const head = (await probe('ls-remote', ['ls-remote', '--exit-code', url, 'HEAD'])).split(/\s/)[0]
        if (!isFullCommit(head)) throw new OperationError('operation-error', 'Invalid GitHub HEAD')
        await probe('clone', ['clone', '--quiet', '--depth=1', '--no-checkout', url, 'probe'])
        await probe('fetch', ['-C', 'probe', 'fetch', '--quiet', '--depth=1', 'origin', 'HEAD'])
        return { head }
      } catch (error) {
        if (settings.githubMode === 'auto') return probeApi()
        throw error
      } finally {
        await rm(cwd, { recursive: true, force: true })
      }
    },

    async settings(input) {
      if (input === null || typeof input !== 'object' || Array.isArray(input)) {
        throw new OperationError('invalid-settings', 'settings must be an object')
      }
      const normalized = networkSettings(input)
      for (const key of ['archiveRoot', 'checkoutRoot']) {
        if (typeof input[key] !== 'string' || input[key].trim().length === 0) {
          throw new OperationError('invalid-settings', `${key} is required`)
        }
        if (!isAbsolute(expandHome(input[key].trim()))) {
          throw new OperationError('invalid-settings', `${key} must be absolute`)
        }
      }
      if (!Array.isArray(input.scanRoots) || input.scanRoots.length === 0
        || input.scanRoots.some((root) => typeof root !== 'string' || root.trim().length === 0
          || !isAbsolute(expandHome(root.trim())))) {
        throw new OperationError('invalid-settings', 'scanRoots must be absolute paths and must not be empty')
      }
      if (typeof input.gitTimeoutMs !== 'number' || input.gitTimeoutMs < 1000 || input.gitTimeoutMs > 600000) {
        throw new OperationError('invalid-settings', 'gitTimeoutMs must be between 1000 and 600000')
      }
      if (typeof input.commandTimeoutMs !== 'number' || input.commandTimeoutMs < 10000 || input.commandTimeoutMs > 3600000) {
        throw new OperationError('invalid-settings', 'commandTimeoutMs must be between 10000 and 3600000')
      }
      if (input.autoCheckMinutes !== undefined
        && (typeof input.autoCheckMinutes !== 'number'
          || !Number.isInteger(input.autoCheckMinutes)
          || input.autoCheckMinutes < 0
          || input.autoCheckMinutes > 1440)) {
        throw new OperationError('invalid-settings', 'autoCheckMinutes must be an integer between 0 and 1440')
      }
      if (input.skipTlsVerify !== undefined && typeof input.skipTlsVerify !== 'boolean') {
        throw new OperationError('invalid-settings', 'skipTlsVerify must be a boolean')
      }
      if (normalized.installerTarball.length > 0) {
        const value = normalized.installerTarball
        if (/^https?:\/\//i.test(value)) {
          let url
          try {
            url = new URL(value)
          } catch {
            throw new OperationError('invalid-settings', 'installerTarball must be a valid URL')
          }
          if (!url.pathname.toLowerCase().endsWith('.tgz')) {
            throw new OperationError('invalid-settings', 'installerTarball URL must point to a .tgz')
          }
        } else {
          const local = localInstallerTarball(value)
          if (local === undefined || !isAbsolute(local)) {
            throw new OperationError('invalid-settings', 'installerTarball must be an http(s) URL or an absolute .tgz path')
          }
          if (!local.toLowerCase().endsWith('.tgz')) {
            throw new OperationError('invalid-settings', 'installerTarball must be a .tgz file')
          }
        }
      }
      const previousMode = store.settings().githubMode
      const saved = await store.setSettings(normalized)
      // A list reload alone would continue showing the previous Git failure.
      // Only retry affected branches, never install or check unrelated sources.
      if (saved.githubMode !== previousMode) {
        const affected = store.repos().filter(repo => repo.packageName !== INSTALLER_PACKAGE
          && sourceOf(repo) === 'git' && (repo.lastCheck?.error || repo.lastCheck?.apiCommit || saved.githubMode === 'api')
          && githubRemote(repo.url))
        if (affected.length) return { settings: saved, recheckIds: affected.map(repo => repo.id) }
      }
      return { settings: saved }
    },

    async install(id, { batch = false, replaceDevelopmentLink, snapshot, job, before } = {}) {
      if (typeof id !== 'string' || id.length === 0) throw new OperationError('invalid-request', 'id is required')
      if (busy.has(id)) throw new OperationError('busy', id)
      busy.add(id)
      let temporaryCheckout
      try {
        const repo = store.find(id)
        if (repo === undefined) throw new OperationError('not-found', id)
        if (repo.packageName === INSTALLER_PACKAGE) throw new OperationError('operation-error', 'the installer cannot install itself')
        const source = sourceOf(repo)
        const checkInstallTarget = async (profile) => {
          requireProfileLock(profile)
          const target = await profilePackage(profile, repo.packageName)
          if (before && target.spec !== before.spec) throw new OperationError('switch-dependency-changed')
          const { developmentLink } = target
          if (batch && !trackedInstall(repo, profile, target)) {
            return { status: 'skipped', reason: developmentLink === undefined ? undefined : 'development-link' }
          }
          if (!batch && developmentLink !== replaceDevelopmentLink) {
            const detail = developmentLink ?? 'the confirmed development link is no longer present'
            throw new OperationError('development-link-confirmation', detail)
          }
          return target
        }
        const initialTarget = await checkInstallTarget(await readProfile(ctx))
        if (initialTarget.status === 'skipped') return initialTarget
        const settings = store.settings()
        if (!batch && needsGit(repo, settings)) await requireGit(settings.gitTimeoutMs, settings)
        if (source === 'git' && repo.url === undefined) throw new OperationError('no-remote-url', 'the entry has no git URL')
        if (source !== 'git' && (typeof repo.path !== 'string' || repo.path.length === 0)) {
          throw new OperationError('no-local-path', 'the entry has no local path')
        }

        let prepared
        if (source === 'git') {
          const branch = repo.branch ?? 'main'
          prepared = snapshot ?? await withRemote(repo.url, settings, async () => {
            let dir = cachePath(repo.url, settings.checkoutRoot)
            if (initialTarget.developmentLink !== undefined) {
              const cache = await realpath(dir).catch(() => resolve(dir))
              if (isInside(cache, initialTarget.developmentLink) || isInside(initialTarget.developmentLink, cache)) {
                // Fetching/checking out a remote commit must not rewrite the live development tree.
                temporaryCheckout = await mkdtemp(join(tmpdir(), 'dki-switch-'))
                dir = join(temporaryCheckout, 'checkout')
              }
            }

            let info = await checkoutInfo(dir, settings.gitTimeoutMs, undefined, settings)
            if (!info.ok && info.reason === 'missing-path') {
              const cloned = await cloneRepo(repo.url, dir, settings.commandTimeoutMs, settings)
              if (!cloned.ok) {
                await rm(dir, { recursive: true, force: true })
                throw commandFailure(cloned, cloned.timedOut ? 'timeout' : 'clone-failed')
              }
              info = await checkoutInfo(dir, settings.gitTimeoutMs, undefined, settings)
            }
            if (!info.ok) throw new OperationError(info.reason, info.detail)
            if (!sameRemote(info.remote, repo.url)) {
              throw new OperationError('clone-mismatch', `the clone tracks ${info.remote || 'no remote'}, expected ${repo.url}`)
            }

            const fetched = await fetchBranch(dir, branch, settings.gitTimeoutMs * 3, settings, repo.url)
            if (!fetched.ok) {
              const code = fetched.timedOut ? 'timeout' : 'fetch-failed'
              const failure = commandFailure(fetched, code)
              if (settings.githubMode !== 'auto' || !remoteApi(repo.url, settings)) {
                await store.update(id, { lastCheck: { at: new Date().toISOString(), error: failure.detail } })
              }
              throw failure
            }
            const tip = await git(['rev-parse', '--verify', `refs/remotes/origin/${branch}^{commit}`], {
              cwd: dir, timeout: settings.gitTimeoutMs, transport: settings,
            })
            if (!tip.ok) throw commandFailure(tip, tip.timedOut ? 'timeout' : 'branch-missing')
            const commit = tip.stdout.trim()
            if (batch) {
              const hasUpdate = repo.lastInstall.commit !== commit
              await store.update(id, { lastCheck: { at: new Date().toISOString(), hasUpdate } })
              if (!hasUpdate) return { status: 'current' }
            }
            const moved = await git(['checkout', '--quiet', '--force', '--detach', commit], {
              cwd: dir, timeout: settings.gitTimeoutMs, transport: settings,
            })
            if (!moved.ok) throw commandFailure(moved, moved.timedOut ? 'timeout' : 'branch-missing')

            const archiveRoot = resolve(expandHome(settings.archiveRoot))
            const directory = await uniqueArchiveDirectory(repo.packageName, archiveRoot)
            const packed = await packRepo({ dir, buildCommand: repo.buildCommand }, settings, { archiveRoot, directoryName: basename(directory) })
            if (!packed.ok) throw new OperationError(packed.reason, packed.detail ?? packed.output)
            return { packed, commit, sourceDir: dir }
          }, repository => prepareApi(repo, settings, repository, batch, job))
          if (prepared.status === 'current' && prepared.commit) {
            await store.update(id, { lastCheck: { at: new Date().toISOString(), apiCommit: prepared.commit, hasUpdate: false } })
          }
          if (prepared.status === 'current') return prepared
        } else if (source === 'local-git') {
          // The local source is a snapshot of the selected branch's latest
          // commit. Nothing is fetched, checked out or cleaned in the
          // developer's repository: staged, unstaged and untracked files stay
          // exactly as they are and never enter the package.
          const info = await checkoutInfo(repo.path, settings.gitTimeoutMs, undefined, settings)
          if (!info.ok) throw new OperationError(info.reason, info.detail)
          const branch = branchName(repo.branch)
            ?? (info.branch !== 'HEAD' ? branchName(info.branch) : undefined)
          if (branch === undefined) {
            throw new OperationError('branch-missing', 'no local branch is selected; register the repository again with a branch')
          }
          const tip = await localBranchTip(repo.path, branch, settings.gitTimeoutMs)
          if (!tip.ok) throw new OperationError('branch-missing', tip.detail)
          const commit = tip.commit
          if (batch) {
            const hasUpdate = repo.lastInstall.commit !== commit
            await store.update(id, { lastCheck: { at: new Date().toISOString(), hasUpdate } })
            if (!hasUpdate) return { status: 'current' }
          }
          temporaryCheckout = await mkdtemp(join(tmpdir(), 'dki-local-'))
          const snapshotDir = join(temporaryCheckout, 'checkout')
          const extracted = await extractCommit(repo.path, commit, snapshotDir, settings.commandTimeoutMs)
          if (!extracted.ok) throw new OperationError(extracted.reason, extracted.detail)
          const bundle = await readBundle(snapshotDir)
          if (bundle.manifest.name !== repo.packageName) {
            throw new OperationError('manifest-mismatch', `${repo.path}@${branch} declares ${bundle.manifest.name}, expected ${repo.packageName}`)
          }
          const archiveRoot = resolve(expandHome(settings.archiveRoot))
          const directory = await uniqueArchiveDirectory(repo.packageName, archiveRoot)
          const packed = await packRepo({ dir: snapshotDir, buildCommand: repo.buildCommand }, settings, { archiveRoot, directoryName: basename(directory) })
          if (!packed.ok) throw new OperationError(packed.reason, packed.detail ?? packed.output)
          prepared = { packed, commit, sourceDir: undefined }
        } else {
          // A legacy registered .tgz is installed directly: no fetch, checkout,
          // build, or pack step, and the archive itself is the installed source.
          const resolved = await realpath(repo.path).catch(() => {
            throw new OperationError('missing-path', `${repo.path} does not exist`)
          })
          let fileInfo
          try {
            fileInfo = await stat(resolved)
          } catch {
            throw new OperationError('missing-path', resolved)
          }
          if (!fileInfo.isFile()) throw new OperationError('invalid-request', `${resolved} is not a file`)
          const manifestResult = await readTarballManifest(resolved, settings.commandTimeoutMs)
          if (!manifestResult.ok) throw new OperationError(manifestResult.reason, manifestResult.detail)
          const manifest = manifestResult.manifest
          if (manifest?.name !== repo.packageName) {
            throw new OperationError('manifest-mismatch', `${resolved} contains ${manifest?.name}, expected ${repo.packageName}`)
          }
          const digestResult = await fileDigest(resolved)
          if (!digestResult.ok) throw new OperationError('missing-path', digestResult.detail)
          if (batch) {
            const hasUpdate = repo.lastInstall.digest !== digestResult.digest
            await store.update(id, { lastCheck: { at: new Date().toISOString(), hasUpdate } })
            if (!hasUpdate) return { status: 'current' }
          }
          prepared = {
            packed: { ok: true, archiveDir: undefined, tarball: resolved, manifest, output: '' },
            digest: digestResult.digest,
            sourceDir: undefined,
          }
        }

        const { packed, sourceDir } = prepared
        if (packed.manifest.name !== repo.packageName) {
          throw new OperationError('manifest-mismatch', `packed ${packed.manifest.name}, expected ${repo.packageName}`)
        }
        if (typeof packed.manifest.version !== 'string' || packed.manifest.version.length === 0) {
          throw new OperationError('manifest-mismatch', 'packed package has no version')
        }
        const patches = bundlePatchFiles(packed.manifest)
        const listing = await listTarballEntries(packed.tarball, settings.commandTimeoutMs)
        if (!listing.ok) throw new OperationError(listing.reason, listing.detail)
        for (const patch of patches) {
          if (!listing.entries.has(`package/${patch.split(sep).join('/')}`)) {
            throw new OperationError('not-bundle', `the tarball does not include ${patch}`)
          }
        }

        validateRuntimeEntries(packed.manifest, listing.entries)
        const archiveHash = await fileDigest(packed.tarball)
        if (!archiveHash.ok) throw new OperationError('pack-failed', archiveHash.detail)
        // A build may have taken minutes. Re-check the link before touching the profile.
        Object.assign(job, { phase: 'installing', cancellable: false })
        const beforeInstall = await readProfile(ctx)
        const target = await checkInstallTarget(beforeInstall)
        if (target.status === 'skipped') return target
        const manager = ctx.get?.('pluginManager')
        const switching = target.developmentLink !== undefined
        const previousFailure = switchFailureFor(repo, beforeInstall)
        // The manager may save a package before failing to enable it, then reject
        // another add of the same spec. Only clear a saved archive from our own attempt.
        const retryingSavedPackage = !batch && previousFailure?.tarball !== undefined && target.spec !== undefined
          && dependencyPath(target.spec, beforeInstall.dir) === resolve(previousFailure.tarball)
        if (!switching && previousFailure !== undefined && target.spec !== undefined && !retryingSavedPackage) {
          throw new OperationError('switch-dependency-changed', target.spec)
        }
        // An existing profile record needs removal. If only a checkout symlink
        // remains after removal, pnpm add can replace it.
        const needsRemoval = (switching && hasPackageRecord(beforeInstall, repo.packageName)) || retryingSavedPackage
        if (typeof manager?.installBundle !== 'function' || (needsRemoval && typeof manager.removeBundle !== 'function')) {
          throw new OperationError('no-plugin-manager', 'pluginManager service is not available')
        }

        let restartReason = previousFailure?.hostRun === HOST_RUN ? previousFailure.restartReason : undefined
        const developmentTargets = switching
          ? [target.developmentLink, target.moduleReal].filter(Boolean)
          : previousFailure?.developmentTargets ?? []
        const recordFailure = async (error, tarball) => {
          const detail = String(error instanceof OperationError ? error.detail ?? error.code : error?.message ?? error).slice(-6000)
          await store.update(id, switchFailuresAfter(store.find(id), beforeInstall, {
            detail, tarball, developmentTargets, restartReason, hostRun: restartReason === undefined ? undefined : HOST_RUN,
          }))
          return new OperationError('switch-install-failed', detail)
        }
        if (needsRemoval) {
          // A manager error can follow a successful pnpm removal (e.g. reload failed).
          // Do not install after any removal error, but report what actually remains.
          let removal
          let removalError
          try {
            removal = await removePackage(manager, repo.packageName)
          } catch (error) {
            removalError = error
          }
          let afterRemoval, remaining
          try {
            afterRemoval = await readProfile(ctx)
            remaining = await profilePackage(afterRemoval, repo.packageName)
          } catch (error) {
            throw removalError ?? commandOrInstallFailure(error, 'uninstall-failed')
          }
          // Tolerate only the exact checkout redirect the owner confirmed, not
          // a different package or newly linked checkout that appeared meanwhile.
          const originalLinkRemains = switching && remaining.developmentLink === target.developmentLink
            && remaining.moduleReal === target.moduleReal
          if (afterRemoval.lock.error || hasPackageRecord(afterRemoval, repo.packageName)
            || (remaining.moduleReal !== undefined && !originalLinkRemains)) {
            throw removalError ?? new OperationError('uninstall-failed', afterRemoval.lock.error ?? 'the old dependency still resolves after removal')
          }
          if (removalError !== undefined) {
            restartReason ??= 'development-link-removed'
            throw await recordFailure(removalError)
          }
          if (removal.application === 'restart-required') restartReason = removal.restartReason ?? 'development-link-removed'
        }

        let result
        let profile
        try {
          if (needsRemoval) await disposeActivation(beforeInstall.dir, repo.packageName)
          result = await installPackage(manager, packed, batch)
          const sourceRoot = sourceDir === undefined ? undefined : await realpath(sourceDir).catch(() => resolve(sourceDir))
          profile = await verifyPackagedInstall(ctx, packed, [...developmentTargets, ...(sourceRoot === undefined ? [] : [sourceRoot])])
        } catch (error) {
          if (switching || previousFailure !== undefined) throw await recordFailure(error, packed.tarball)
          const last = repo.lastInstall
          if (!last?.archiveDigest || !trackedInstall(repo, beforeInstall, target)
            || resolve(last.tarball) === resolve(packed.tarball)) throw error
          // A manager may save the new spec before rejecting activation. Never
          // remove a package or overwrite a different concurrent installation.
          let note
          try {
            const hash = await fileDigest(last.tarball)
            if (!hash.ok || hash.digest !== last.archiveDigest) throw Error('previous archive missing or modified')
            const current = await readProfile(ctx)
            requireProfileLock(current)
            const live = await profilePackage(current, repo.packageName)
            if (current.dir !== beforeInstall.dir || live.developmentLink || !live.spec
              || dependencyPath(live.spec, current.dir) !== resolve(packed.tarball)
              || store.find(id)?.lastInstall?.tarball !== last.tarball) throw error
            const prior = { tarball: last.tarball, manifest: { name: repo.packageName, version: last.version } }
            const restored = await installPackage(manager, prior, batch)
            await verifyPackagedInstall(ctx, prior, [])
            note = `restored ${last.version} (${restored.application})`
            if (restored.application === 'restart-required') {
              await store.update(id, { lastInstall: { ...last, application: restored.application, hostRun: HOST_RUN, restartReason: restored.restartReason } })
            }
          } catch (failure) {
            if (failure === error) throw error
            note = `restore failed: ${failure.detail ?? failure.message ?? failure}`
          }
          throw new OperationError(error.code ?? 'install-failed', `${error.detail ?? error.message}\n${note}`)
        }

        // Never hot-mount over a replacement or when removal itself is pending a restart.
        const application = restartReason === undefined ? result.application : 'restart-required'
        const activation = !batch && target.spec === undefined && !switching && restartReason === undefined
          && application === 'restart-required'
          ? await attemptActivation(ctx, profile.dir, repo.packageName)
          : undefined

        const lastInstall = {
          at: new Date().toISOString(),
          version: packed.manifest.version,
          archive: packed.archiveDir,
          tarball: packed.tarball,
          archiveDigest: archiveHash.digest,
          application,
          restartReason: restartReason ?? result.restartReason,
          ...(prepared.commit === undefined ? {} : { commit: prepared.commit }),
          ...(prepared.digest === undefined ? {} : { digest: prepared.digest }),
          ...(activation === undefined
            ? {}
            : {
                activation: {
                  kind: activation.kind,
                  ...(activation.reason === undefined ? {} : { reason: activation.reason }),
                  ...(activation.detail === undefined ? {} : { detail: activation.detail }),
                  hostRun: HOST_RUN,
                  at: new Date().toISOString(),
                },
              }),
          ...(application === 'restart-required' ? { hostRun: HOST_RUN } : {}),
        }
        await store.update(id, {
          lastInstall,
          ...(previousFailure === undefined ? {} : switchFailuresAfter(store.find(id), beforeInstall)),
          lastCheck: { at: lastInstall.at, hasUpdate: false, ...(prepared.apiCommit ? { apiCommit: prepared.apiCommit } : {}) },
        })
        if (batch) return { status: 'updated', application }

        const enriched = await derive(store.find(id), settings, profile)
        return { repo: enriched, profile: { name: profile.name, dir: profile.dir },
          result: installSummary({ ...result, application, restartReason: lastInstall.restartReason }), install: lastInstall,
        }
      } finally {
        if (temporaryCheckout !== undefined) await rm(temporaryCheckout, { recursive: true, force: true }).catch(() => {})
        busy.delete(id)
      }
    },

    async uninstall(id) {
      if (typeof id !== 'string' || id.length === 0) throw new OperationError('invalid-request', 'id is required')
      if (busy.has(id)) throw new OperationError('busy', id)
      busy.add(id)
      try {
        const repo = store.find(id)
        if (repo === undefined) throw new OperationError('not-found', id)
        if (repo.packageName === INSTALLER_PACKAGE) throw new OperationError('operation-error', 'the installer cannot uninstall itself')
        const manager = ctx.get?.('pluginManager')
        if (manager === undefined || typeof manager.removeBundle !== 'function') {
          throw new OperationError('no-plugin-manager', 'pluginManager service is not available')
        }
        const result = await removePackage(manager, repo.packageName, false)
        await store.update(id, { lastInstall: undefined })
        const profile = await readProfile(ctx)
        await disposeActivation(profile.dir, repo.packageName)
        const stillInstalled = dependencySpec(profile.manifest, repo.packageName) !== undefined
        return { repo: await inspect(store, store.find(id), ctx), result: installSummary(result), stillInstalled }
      } finally {
        busy.delete(id)
      }
    },

    async scan() {
      const settings = store.settings()
      const profile = await readProfile(ctx)
      const dependencies = profile.manifest.dependencies
      if (dependencies === null || typeof dependencies !== 'object' || Array.isArray(dependencies)) {
        return { suggestions: [], scanned: 0 }
      }
      const registered = new Set(store.repos().map((repo) => repo.packageName))
      const suggestions = []
      for (const [name, spec] of Object.entries(dependencies)) {
        if (typeof spec !== 'string' || !spec.startsWith('file:') || registered.has(name)) continue
        const manifest = await installedManifest(spec, profile.dir, settings.commandTimeoutMs)
        if (manifest === undefined) continue
        const packageName = typeof manifest.name === 'string' ? manifest.name : name
        if (registered.has(packageName)) continue
        const target = dependencyPath(spec, profile.dir)
        const checkout = await findCheckout(packageName, {
          hint: target,
          roots: settings.scanRoots.map((root) => resolve(expandHome(root))),
          timeout: settings.gitTimeoutMs,
        })
        const facts = checkout === undefined ? undefined : await checkoutInfo(checkout, settings.gitTimeoutMs)
        const origin = facts?.remote
        const url = scanRegistrationUrl(origin || manifest?.repository?.url || manifest?.repository)
        // `checkout` is a local git source the page can register directly and
        // `branch` preselects the branch currently checked out. `tarball` is
        // kept only as legacy scan information; registering an archive is gone.
        suggestions.push({
          packageName,
          version: typeof manifest.version === 'string' ? manifest.version : undefined,
          spec,
          tarball: target?.endsWith('.tgz') ? target : undefined,
          checkout,
          branch: facts?.ok && facts.branch !== 'HEAD' ? facts.branch : undefined,
          url,
          found: url !== undefined,
        })
        if (suggestions.length >= 100) break
      }
      return { suggestions, scanned: Object.keys(dependencies).length }
    },
  }

  return {
    ...operations,
    checkAll: mutation(async (recheckIds) => {
      if (checkingRepos) throw new OperationError('busy')
      checkingRepos = true
      try {
        if (recheckIds === undefined) return await operations.checkAll()
        if (!Array.isArray(recheckIds)) throw new OperationError('invalid-request')
        const selected = new Set(recheckIds)
        return await operations.checkAll(store.repos().filter(repo => selected.has(repo.id)
          && repo.packageName !== INSTALLER_PACKAGE && sourceOf(repo) === 'git' && githubRemote(repo.url)))
      } finally {
        checkingRepos = false
      }
    }),
    checkInstaller,
    updateInstaller,
    register: mutation(register),
    setBuildCommand: exclusiveMutation(async (id, command) => {
      const repo = store.find(id)
      if (!repo || sourceOf(repo) === 'tgz' || typeof command !== 'string' || command.includes('\0')) {
        throw new OperationError('invalid-request', 'expected a Git source and a build command')
      }
      await store.update(id, { buildCommand: command.trim() })
      return { id }
    }),
    remove: mutation(operations.remove),
    settings: exclusiveMutation(operations.settings),
    testConnection: mutation(operations.testConnection),
    install: (id, replaceDevelopmentLink) => runInstall(id, { replaceDevelopmentLink }),
    uninstall: exclusiveMutation(operations.uninstall),
    trackingRegister: mutation((input) => trackingRegister(input)),
    trackingCheck: mutation((packageName) => trackingCheck(packageName)),
    trackingInstall: exclusiveMutation((packageName, sha) => trackingInstall(packageName, sha)),
    async updateAll() {
      const result = { updated: [], failed: [], skipped: [], current: 0 }
      const skip = (packageName, reason) => {
        result.skipped.push(packageName)
        if (reason === 'development-link') (result.skippedDevelopmentLinks ??= []).push(packageName)
      }
      const candidates = await exclusiveMutation(async () => {
        const profile = await readProfile(ctx)
        requireProfileLock(profile)
        const selected = []
        for (const repo of store.repos()) {
          if (repo.packageName === INSTALLER_PACKAGE) continue
          const target = await profilePackage(profile, repo.packageName)
          if (target.developmentLink !== undefined) skip(repo.packageName, 'development-link')
          else if (target.spec !== undefined) {
            if (trackedInstall(repo, profile, target)) selected.push(repo)
            else skip(repo.packageName)
          }
        }
        if (selected.some(repo => needsGit(repo, store.settings()))) await requireGit(store.settings().gitTimeoutMs, store.settings())
        return selected
      })()
      await mapLimit(candidates, 3, async repo => {
        const { id, packageName } = repo
        const source = sourceOf(repo)
        try {
          const { status, application, reason } = await runInstall(id, { batch: true })
          if (status === 'current') result.current += 1
          else if (status === 'updated') result.updated.push({ packageName, source, application })
          else skip(packageName, reason)
        } catch (error) {
          const reason = error instanceof OperationError ? error.code : 'operation-error'
          const detail = error instanceof OperationError ? error.detail : String(error)
          result.failed.push({ packageName, source, reason, detail: detail?.slice(-6000) })
        }
      })
      return result
    },
  }
}

/**
 * Wrap a plugin-manager exception without hiding a certificate failure.
 * @param {any} error - Caught value.
 * @param {string} fallback - Reason code for ordinary failures.
 * @returns {OperationError} Failure.
 */
function commandOrInstallFailure(error, fallback) {
  const detail = diagnosticDetail(String(error instanceof Error ? error.message : error))
  return new OperationError(isCertificateFailure(error) ? CERTIFICATE_REASON : fallback, detail)
}

function rejectedByManager(result) {
  return result == null || result.application === 'failed' || result.application === 'cancelled' || result.error !== undefined
}

function managerFailureDetail(result, action = 'installation') {
  const { error, stage, packageResult, restartReason } = result ?? {}
  // A successful pnpm run can precede a failed profile reload. Its progress
  // output is not the reason the manager rejected activation.
  const reason = [error?.diagnostic, error?.detail, error?.message, error,
    packageResult?.exitCode === 0 ? undefined : packageResult?.output, restartReason]
    .find(value => typeof value === 'string' && value.trim())
  const code = typeof error?.code === 'string' && error.code !== reason && error.code
  const message = [code, reason].filter(Boolean).join(': ') || `the plugin manager rejected the ${action}`
  return diagnosticDetail(stage ? `[${stage}] ${message}` : message)
}

async function removePackage(manager, name, switching = true) {
  let result
  try {
    result = await manager.removeBundle(name)
  } catch (error) {
    throw commandOrInstallFailure(error, 'uninstall-failed')
  }
  if (rejectedByManager(result)) {
    const reason = switching && result?.error?.code === 'stop-profile' ? 'switch-stop-profile' : 'uninstall-failed'
    throw new OperationError(reason, managerFailureDetail(result, 'removal'))
  }
  return result
}

async function installPackage(manager, packed, batch) {
  let result
  try {
    result = await manager.installBundle(`file:${packed.tarball}`, {
      enabled: !batch, // Updating an existing package must not enable an unselected bundle.
      expected: { name: packed.manifest.name, version: packed.manifest.version },
    })
  } catch (error) {
    throw commandOrInstallFailure(error, 'install-failed')
  }
  if (rejectedByManager(result)) {
    const detail = managerFailureDetail(result)
    throw new OperationError(isCertificateFailure(detail) ? CERTIFICATE_REASON : 'install-failed', detail)
  }
  return result
}

/** Prefer HTTPS in scan suggestions only; never rewrite a checkout or a manually supplied remote. */
function scanRegistrationUrl(value) {
  if (typeof value !== 'string') return undefined
  const url = value.trim().replace(/^git\+/, '')
  if (!url) return undefined
  // Match only GitHub's public SSH endpoints and owner/repository paths (not host aliases or custom ports).
  const match = /^(?:git@github\.com:|ssh:\/\/git@(?:github\.com(?::22)?|ssh\.github\.com:443)\/)([a-z\d-]+)\/([\w.-]+)\/?$/i.exec(url)
  if (!match || match[2] === '.' || match[2] === '..') return url
  return `https://github.com/${match[1]}/${match[2]}`
}

/**
 * Find a checkout whose package.json declares the package name.
 * @param {string} packageName - Package to find.
 * @param {{ hint?: string, roots: string[], timeout: number }} options - Search options.
 * @returns {Promise<string | undefined>} Checkout path.
 */
async function findCheckout(packageName, options) {
  const matches = async (directory) => {
    const result = await readJson(join(directory, 'package.json'))
    return result.ok && result.value?.name === packageName
  }

  if (options.hint !== undefined) {
    try {
      const info = await stat(options.hint)
      if (info.isDirectory() && (await matches(options.hint))) {
        const facts = await checkoutInfo(options.hint, options.timeout)
        if (facts.ok) return facts.toplevel
      }
    } catch {
      // A tarball or missing path simply has no checkout here.
    }
  }

  let visited = 0
  for (const root of options.roots) {
    try {
      const info = await stat(root)
      if (!info.isDirectory()) continue
    } catch {
      continue
    }
    const queue = [{ directory: root, depth: 0 }]
    while (queue.length > 0 && visited < 4000) {
      const current = queue.shift()
      visited += 1
      if (current.depth > 0 && (await matches(current.directory))) {
        const facts = await checkoutInfo(current.directory, options.timeout)
        if (facts.ok) return facts.toplevel
      }
      if (current.depth >= 3) continue
      let entries = []
      try {
        entries = await readdir(current.directory, { withFileTypes: true })
      } catch {
        continue
      }
      for (const entry of entries.slice(0, 500)) {
        if (!entry.isDirectory() || SKIP_DIRECTORIES.has(entry.name) || entry.name.startsWith('.')) continue
        queue.push({ directory: join(current.directory, entry.name), depth: current.depth + 1 })
      }
    }
  }
  return undefined
}
