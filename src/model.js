import { resolve, sep } from 'node:path'

export const REGISTRY_VERSION = 2

export const DEFAULT_SETTINGS = Object.freeze({
  archiveRoot: '~/Documents/deepseek-harness/.plugin-packages',
  checkoutRoot: '~/Documents/deepseek-harness/plugin-repos',
  scanRoots: ['~/Project', '~/Documents/deepseek-harness'],
  gitTimeoutMs: 20000,
  commandTimeoutMs: 600000,
  defaultBuildCommand: '',
  autoCheckMinutes: 10,
  gitCaFile: '',
  httpsProxy: '',
  githubMode: 'git',
  githubIp: '',
  skipTlsVerify: false,
  installerTarball: '',
})

const STATUS_VALUES = new Set([
  'current',
  'update-available',
  'update-unknown',
  'not-installed',
  'missing',
  'archive-missing',
  'error',
])

// Tracking is independent of a registry entry: it describes where an already
// installed `.tgz` came from, not a source the installer manages.
export const TRACKING_STATUS_VALUES = new Set([
  'not-checked',
  'same-version-unverified',
  'same-commit',
  'same-version-different-commit',
  'update-available',
  'upstream-older',
  'check-error',
  'rate-limited',
  'local-source-changed',
  'not-installed',
])

const FULL_COMMIT = /^[a-f0-9]{40}$/
const GITHUB_REPOSITORY = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]+$/

// A registry entry is fetched from one of three places. Entries written before
// the source field existed only carry a URL and keep the remote pipeline.
const SOURCE_VALUES = new Set(['git', 'local-git', 'tgz'])

/** @param {unknown} value @returns {string | undefined} */
function text(value) {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined
}

/**
 * Normalize a selected branch without substituting another branch.
 *
 * Non-empty input is preserved exactly. A typo or a valid Git branch that the
 * old regex did not cover must fail later with an explicit git/GitHub error;
 * it must never silently become `main`. Callers that have no branch at all get
 * `undefined`, which they may treat as "not selected" or default explicitly.
 * @param {unknown} value - Raw branch.
 * @returns {string | undefined} Trimmed branch, or undefined when absent.
 */
export function branchName(value) {
  return text(value)
}

/** @param {unknown} value @param {boolean} fallback @returns {boolean} */
function flag(value, fallback) {
  return typeof value === 'boolean' ? value : fallback
}

/** @param {unknown} value @param {number} min @param {number} max @param {number} fallback */
function milliseconds(value, min, max, fallback) {
  const number = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(number) && number >= min && number <= max ? Math.round(number) : fallback
}

/** @param {unknown} value @param {number} fallback @returns {number} Whole minutes, 0 meaning disabled. */
function minutes(value, fallback) {
  const number = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(number) && number >= 0 && number <= 1440 ? Math.round(number) : fallback
}

/**
 * Normalize persisted settings while keeping unknown fields out.
 *
 * `gitCaFile`, `httpsProxy` and `skipTlsVerify` only reach the git/npm child
 * processes started by this installer. They never change the machine's git
 * configuration or any other process.
 *
 * `installerTarball` optionally replaces the Installer's own git install
 * source with an `.tgz` URL or an absolute local path.
 * @param {unknown} input - Raw settings.
 * @returns {{ archiveRoot: string, checkoutRoot: string, scanRoots: string[], gitTimeoutMs: number, commandTimeoutMs: number, defaultBuildCommand: string, autoCheckMinutes: number, gitCaFile: string, httpsProxy: string, skipTlsVerify: boolean, installerTarball: string }} Settings.
 */
export function normalizeSettings(input) {
  const value = input !== null && typeof input === 'object' && !Array.isArray(input) ? input : {}
  const scanRoots = Array.isArray(value.scanRoots)
    ? value.scanRoots.map(text).filter((item) => item !== undefined)
    : [...DEFAULT_SETTINGS.scanRoots]
  return {
    archiveRoot: text(value.archiveRoot) ?? DEFAULT_SETTINGS.archiveRoot,
    checkoutRoot: text(value.checkoutRoot) ?? DEFAULT_SETTINGS.checkoutRoot,
    scanRoots: scanRoots.length > 0 ? scanRoots : [...DEFAULT_SETTINGS.scanRoots],
    gitTimeoutMs: milliseconds(value.gitTimeoutMs, 1000, 600000, DEFAULT_SETTINGS.gitTimeoutMs),
    commandTimeoutMs: milliseconds(value.commandTimeoutMs, 10000, 3600000, DEFAULT_SETTINGS.commandTimeoutMs),
    defaultBuildCommand: typeof value.defaultBuildCommand === 'string' ? value.defaultBuildCommand.trim() : '',
    autoCheckMinutes: minutes(value.autoCheckMinutes, DEFAULT_SETTINGS.autoCheckMinutes),
    // Accept the short names used by early settings documents and the page.
    gitCaFile: text(value.gitCaFile) ?? text(value.caFile) ?? '',
    httpsProxy: text(value.httpsProxy) ?? text(value.proxy) ?? '',
    githubMode: ['api', 'auto'].includes(value.githubMode) ? value.githubMode : 'git',
    githubIp: text(value.githubIp) ?? '',
    skipTlsVerify: flag(value.skipTlsVerify, flag(value.insecureSkipTlsVerify, false)),
    installerTarball: text(value.installerTarball)
      ?? text(value.installerTarballUrl)
      ?? text(value.installerTarballPath)
      ?? '',
  }
}

/** @param {unknown} value @returns {{ at: string, error?: string, errorReason?: string, hasUpdate?: boolean, dirty?: boolean } | undefined} */
function normalizeCheck(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const at = text(value.at)
  if (at === undefined || Number.isNaN(Date.parse(at))) return undefined
  const result = { at }
  if (typeof value.apiCommit === 'string' && /^[a-f0-9]{40}$/i.test(value.apiCommit)) result.apiCommit = value.apiCommit
  if (typeof value.gitCommit === 'string' && /^[a-f0-9]{40}$/i.test(value.gitCommit)) result.gitCommit = value.gitCommit
  if (value.withoutClone === true) result.withoutClone = true
  const error = text(value.error)
  if (error !== undefined) result.error = error
  const errorReason = text(value.errorReason)
  if (errorReason !== undefined) result.errorReason = errorReason
  if (typeof value.hasUpdate === 'boolean') result.hasUpdate = value.hasUpdate
  if (typeof value.dirty === 'boolean') result.dirty = value.dirty
  return result
}

/** @param {unknown} value @returns {Record<string, unknown> | undefined} */
function normalizeInstall(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const at = text(value.at)
  const version = text(value.version)
  if (at === undefined || Number.isNaN(Date.parse(at)) || version === undefined) return undefined
  const result = {
    at,
    version,
    commit: text(value.commit),
    digest: text(value.digest),
    archiveDigest: text(value.archiveDigest),
    archive: text(value.archive),
    tarball: text(value.tarball),
    application: text(value.application),
    restartReason: text(value.restartReason),
    hostRun: text(value.hostRun),
    dirty: typeof value.dirty === 'boolean' ? value.dirty : undefined,
  }
  return Object.fromEntries(Object.entries(result).filter(([, item]) => item !== undefined))
}

/** @param {unknown} value @returns {{ spec: string, path: string, digest: string, version: string, enabled: boolean } | undefined} */
function normalizeTrackingLocal(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const spec = text(value.spec)
  const path = text(value.path)
  const digest = text(value.digest)
  const version = text(value.version)
  if (spec === undefined || path === undefined || digest === undefined || version === undefined) return undefined
  if (!/^[a-f0-9]{64}$/.test(digest)) return undefined
  return { spec, path, digest, version, enabled: value.enabled === true }
}

/** @param {unknown} value @returns {Record<string, any> | undefined} */
function normalizeTrackingCheck(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const at = text(value.at)
  const status = text(value.status)
  if (at === undefined || Number.isNaN(Date.parse(at)) || status === undefined || !TRACKING_STATUS_VALUES.has(status)) {
    return undefined
  }
  const result = { at, status }
  if (typeof value.sha === 'string' && FULL_COMMIT.test(value.sha)) result.sha = value.sha
  const version = text(value.version)
  if (version !== undefined) result.version = version
  const error = text(value.error)
  if (error !== undefined) result.error = error
  const rateLimitReset = text(value.rateLimitReset)
  if (rateLimitReset !== undefined && !Number.isNaN(Date.parse(rateLimitReset))) result.rateLimitReset = rateLimitReset
  return result
}

/** @param {unknown} value @returns {{ sha: string, version: string } | undefined} */
function normalizeTrackingCandidate(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  if (typeof value.sha !== 'string' || !FULL_COMMIT.test(value.sha)) return undefined
  const version = text(value.version)
  return version === undefined ? undefined : { sha: value.sha, version }
}

/** @param {unknown} value @returns {Record<string, any> | undefined} */
function normalizeTrackingInstall(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const at = text(value.at)
  const version = text(value.version)
  if (at === undefined || Number.isNaN(Date.parse(at)) || version === undefined) return undefined
  if (typeof value.sha !== 'string' || !FULL_COMMIT.test(value.sha)) return undefined
  const result = {
    at,
    version,
    sha: value.sha,
    tarball: text(value.tarball),
    application: text(value.application),
    restartReason: text(value.restartReason),
    hostRun: text(value.hostRun),
    saved: typeof value.saved === 'boolean' ? value.saved : undefined,
    enabled: typeof value.enabled === 'boolean' ? value.enabled : undefined,
  }
  return Object.fromEntries(Object.entries(result).filter(([, item]) => item !== undefined))
}

/**
 * Normalize one upstream-tracking record. Records are scoped by profile and
 * package name, so two profiles may track the same package independently.
 * A non-empty branch is preserved even when it is unusual, so a later check
 * fails explicitly instead of silently switching the record to another branch.
 * @param {unknown} input - Raw record.
 * @returns {Record<string, any> | null} Record, or null when it cannot be used.
 */
export function normalizeTrackingRecord(input) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) return null
  const id = text(input.id)
  const profileDir = text(input.profileDir)
  const packageName = text(input.packageName)
  const repository = text(input.repository)
  if (id === undefined || profileDir === undefined || packageName === undefined) return null
  if (repository === undefined || !GITHUB_REPOSITORY.test(repository)) return null
  const branch = branchName(input.branch) ?? 'main'
  const record = {
    id,
    profileDir,
    packageName,
    repository,
    branch,
    registeredAt: text(input.registeredAt),
    local: normalizeTrackingLocal(input.local),
    lastCheck: normalizeTrackingCheck(input.lastCheck),
    candidate: normalizeTrackingCandidate(input.candidate),
    lastInstall: normalizeTrackingInstall(input.lastInstall),
  }
  return Object.fromEntries(Object.entries(record).filter(([, value]) => value !== undefined))
}

// The registry is shared; a failed replacement only describes the affected profile.
function normalizeSwitchFailures(value) {
  if (!Array.isArray(value)) return undefined
  const failures = value.flatMap((failure) => {
    const profileDir = text(failure?.profileDir)
    if (profileDir === undefined) return []
    return [{
      profileDir, detail: text(failure.detail), tarball: text(failure.tarball),
      hostRun: text(failure.hostRun), restartReason: text(failure.restartReason),
      developmentTargets: Array.isArray(failure.developmentTargets) ? failure.developmentTargets.map(text).filter(Boolean) : [],
    }]
  })
  return failures.length > 0 ? failures : undefined
}

/**
 * Normalize one registry entry. Remote entries keep their URL and branch; local
 * git entries keep an absolute `path` and the branch selected at registration.
 * Legacy local entries without a branch keep resolving the checked-out branch;
 * tarball entries are still read for old registrations but are no longer a
 * registration source. A source is never guessed from the presence of a path
 * alone, so entries written before the source field existed still read as
 * remote entries and are not migrated into a local source behind the user's
 * back. A non-empty branch is preserved so an unsupported value is reported by
 * the next git operation instead of being rewritten to `main`.
 * @param {unknown} input - Raw entry.
 * @returns {Record<string, any> | null} Entry, or null when it cannot be used.
 */
export function normalizeRepo(input) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) return null
  const id = text(input.id)
  const packageName = text(input.packageName)
  if (id === undefined || packageName === undefined) return null
  const source = typeof input.source === 'string' && SOURCE_VALUES.has(input.source) ? input.source : 'git'
  const repo = {
    id,
    packageName,
    name: text(input.name) ?? packageName,
    source,
    buildCommand: typeof input.buildCommand === 'string' ? input.buildCommand.trim() : '',
    addedAt: text(input.addedAt),
    lastCheck: normalizeCheck(input.lastCheck),
    lastInstall: normalizeInstall(input.lastInstall),
    switchFailures: normalizeSwitchFailures(input.switchFailures),
  }
  if (source === 'git') {
    repo.url = text(input.url)
    repo.branch = branchName(input.branch) ?? 'main'
  } else if (source === 'local-git') {
    repo.path = text(input.path)
    repo.branch = branchName(input.branch)
  } else {
    repo.path = text(input.path)
  }
  return Object.fromEntries(Object.entries(repo).filter(([, value]) => value !== undefined))
}

/**
 * Normalize a whole registry document, dropping unusable entries and duplicates.
 * @param {unknown} input - Raw document.
 * @returns {{ version: number, settings: ReturnType<typeof normalizeSettings>, repos: Record<string, any>[], tracking: Record<string, any>[] }} Registry.
 */
export function normalizeRegistry(input) {
  const value = input !== null && typeof input === 'object' && !Array.isArray(input) ? input : {}
  const seenIds = new Set()
  const seenNames = new Set()
  const repos = []
  if (Array.isArray(value.repos)) {
    for (const raw of value.repos) {
      const repo = normalizeRepo(raw)
      if (repo === null || seenIds.has(repo.id) || seenNames.has(repo.packageName)) continue
      seenIds.add(repo.id)
      seenNames.add(repo.packageName)
      repos.push(repo)
    }
  }
  const seenTracking = new Set()
  const tracking = []
  if (Array.isArray(value.tracking)) {
    for (const raw of value.tracking) {
      const record = normalizeTrackingRecord(raw)
      const key = record === null ? '' : `${record.profileDir}\u0000${record.packageName}`
      if (record === null || seenTracking.has(key)) continue
      seenTracking.add(key)
      tracking.push(record)
    }
  }
  return { version: REGISTRY_VERSION, settings: normalizeSettings(value.settings), repos, tracking }
}

/**
 * The source a registry entry is fetched from. Missing values are remote entries.
 * @param {{ source?: string } | null | undefined} repo - Entry or partial entry.
 * @returns {'git' | 'local-git' | 'tgz'} Source id.
 */
export function sourceOf(repo) {
  return repo?.source === 'local-git' || repo?.source === 'tgz' ? repo.source : 'git'
}

/**
 * Derive the primary display status.
 * @param {{ error?: boolean, archiveMissing?: boolean, missing?: boolean, installed?: boolean, updateAvailable?: boolean, updateKnown?: boolean }} input - Facts.
 * @returns {string} Status id.
 */
export function statusOf(input) {
  if (input.error) return 'error'
  if (input.archiveMissing) return 'archive-missing'
  if (input.missing) return 'missing'
  if (!input.installed) return 'not-installed'
  if (input.updateKnown === false) return 'update-unknown'
  if (input.updateAvailable) return 'update-available'
  return 'current'
}

/** @param {string} status @returns {boolean} Whether the status is known. */
export function isStatus(status) {
  return STATUS_VALUES.has(status)
}

/**
 * Compute booleans the page uses to enable actions.
 * @param {{ installed?: boolean, updateAvailable?: boolean, missing?: boolean, error?: boolean }} repo - Repository with derived facts.
 * @returns {{ hasUpdate: boolean, needsInstall: boolean, canInstall: boolean }} Flags.
 */
export function repoFlags(repo) {
  const hasUpdate = repo.updateAvailable === true
  return {
    hasUpdate,
    needsInstall: repo.installed !== true || hasUpdate,
    // A missing cache clone is recoverable: installing clones it again first.
    canInstall: repo.error !== true,
  }
}

/**
 * A unique archive directory name; the caller appends a suffix on collision.
 * @param {string} packageName - Package name.
 * @param {Date} [date] - Clock.
 * @returns {string} Directory name.
 */
export function archiveDirectoryName(packageName, date = new Date()) {
  const pad = (value) => String(value).padStart(2, '0')
  const stamp = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
  const safe = packageName.replace(/^@/, '').replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '')
  return `${safe || 'package'}-${stamp}`
}

/** @param {string} value @returns {string} First eight characters. */
export function shortCommit(value) {
  return typeof value === 'string' ? value.slice(0, 8) : ''
}

/**
 * Whether a path is the same as, or below, another path.
 * @param {string} parent - Parent directory.
 * @param {string} child - Candidate child.
 * @returns {boolean} True when child is inside parent.
 */
export function isInside(parent, child) {
  const root = resolve(parent)
  const target = resolve(child)
  return target === root || target.startsWith(root + sep)
}
