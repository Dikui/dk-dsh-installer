import { createHash } from 'node:crypto'
import { resolve, sep } from 'node:path'

export const REGISTRY_VERSION = 1

export const DEFAULT_SETTINGS = Object.freeze({
  archiveRoot: '~/Documents/deepseek-harness/.plugin-packages',
  checkoutRoot: '~/Documents/deepseek-harness/plugin-repos',
  scanRoots: ['~/Project', '~/Documents/deepseek-harness'],
  gitTimeoutMs: 20000,
  commandTimeoutMs: 600000,
  defaultBuildCommand: '',
  autoCheckMinutes: 10,
})

const STATUS_VALUES = new Set([
  'current',
  'remote-ahead',
  'local-ahead',
  'diverged',
  'dirty',
  'local-changes',
  'not-installed',
  'missing',
  'error',
])

/** @param {unknown} value @returns {string | undefined} */
function text(value) {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined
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
 * @param {unknown} input - Raw settings.
 * @returns {{ archiveRoot: string, checkoutRoot: string, scanRoots: string[], gitTimeoutMs: number, commandTimeoutMs: number, defaultBuildCommand: string, autoCheckMinutes: number }} Settings.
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
  }
}

/** @param {unknown} value @returns {{ at: string, error?: string, hasUpdate?: boolean } | undefined} */
function normalizeCheck(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const at = text(value.at)
  if (at === undefined || Number.isNaN(Date.parse(at))) return undefined
  const result = { at }
  const error = text(value.error)
  if (error !== undefined) result.error = error
  if (typeof value.hasUpdate === 'boolean') result.hasUpdate = value.hasUpdate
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
    dirty: value.dirty === true,
    worktreeHash: text(value.worktreeHash),
    archive: text(value.archive),
    tarball: text(value.tarball),
    application: text(value.application),
    restartReason: text(value.restartReason),
  }
  return Object.fromEntries(Object.entries(result).filter(([, item]) => item !== undefined))
}

/**
 * Normalize one registry entry.
 * @param {unknown} input - Raw entry.
 * @returns {Record<string, any> | null} Entry, or null when it cannot be used.
 */
export function normalizeRepo(input) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) return null
  const id = text(input.id)
  const packageName = text(input.packageName)
  const path = text(input.path)
  if (id === undefined || packageName === undefined || path === undefined) return null
  const repo = {
    id,
    packageName,
    name: text(input.name) ?? packageName,
    path,
    url: text(input.url),
    branch: text(input.branch),
    buildCommand: typeof input.buildCommand === 'string' ? input.buildCommand.trim() : '',
    addedAt: text(input.addedAt),
    lastCheck: normalizeCheck(input.lastCheck),
    lastInstall: normalizeInstall(input.lastInstall),
  }
  return Object.fromEntries(Object.entries(repo).filter(([, value]) => value !== undefined))
}

/**
 * Normalize a whole registry document, dropping unusable entries and duplicates.
 * @param {unknown} input - Raw document.
 * @returns {{ version: number, settings: ReturnType<typeof normalizeSettings>, repos: Record<string, any>[] }} Registry.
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
  return { version: REGISTRY_VERSION, settings: normalizeSettings(value.settings), repos }
}

/**
 * Derive the primary display status.
 * @param {{ error?: boolean, missing?: boolean, installed?: boolean, ahead?: number, behind?: number, dirty?: boolean, sourceChanged?: boolean }} input - Facts.
 * @returns {string} Status id.
 */
export function statusOf(input) {
  if (input.error) return 'error'
  if (input.missing) return 'missing'
  if (!input.installed) return 'not-installed'
  const ahead = Number(input.ahead) || 0
  const behind = Number(input.behind) || 0
  if (ahead > 0 && behind > 0) return 'diverged'
  if (behind > 0) return 'remote-ahead'
  if (input.dirty) return 'dirty'
  if (input.sourceChanged) return 'local-changes'
  if (ahead > 0) return 'local-ahead'
  return 'current'
}

/** @param {string} status @returns {boolean} Whether the status is known. */
export function isStatus(status) {
  return STATUS_VALUES.has(status)
}

/**
 * Compute booleans the page uses to enable actions.
 * @param {Record<string, any>} repo - Repository with derived facts.
 * @returns {{ hasUpdate: boolean, needsInstall: boolean, canPull: boolean, canInstall: boolean }} Flags.
 */
export function repoFlags(repo) {
  const hasUpdate = Number(repo.behind) > 0
  return {
    hasUpdate,
    needsInstall: repo.installed !== true || repo.sourceChanged === true || repo.dirty === true,
    canPull: hasUpdate && repo.dirty !== true && repo.missing !== true && repo.error == null,
    canInstall: repo.missing !== true && repo.error == null,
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

/**
 * Parse `git rev-list --left-right --count HEAD...@{u}` output.
 * @param {string} output - Command output.
 * @returns {{ ahead: number, behind: number } | null} Counts, or null when unparsable.
 */
export function parseAheadBehind(output) {
  const parts = String(output ?? '').trim().split(/\s+/)
  if (parts.length !== 2) return null
  const ahead = Number(parts[0])
  const behind = Number(parts[1])
  if (!Number.isInteger(ahead) || !Number.isInteger(behind) || ahead < 0 || behind < 0) return null
  return { ahead, behind }
}

/**
 * Summarize `git status --porcelain` output.
 * @param {string} output - Status output.
 * @returns {{ dirty: boolean, count: number }} Summary.
 */
export function parsePorcelain(output) {
  const lines = String(output ?? '').split('\n').filter((line) => line.trim().length > 0)
  return { dirty: lines.length > 0, count: lines.length }
}

/**
 * Content hash that changes when the installed checkout changes, including dirty files.
 * @param {{ commit?: string, status?: string, diff?: string }} input - Git facts.
 * @returns {string} Hex digest.
 */
export function worktreeHash(input) {
  return createHash('sha256')
    .update(String(input.commit ?? ''))
    .update('\n')
    .update(String(input.status ?? ''))
    .update('\n')
    .update(String(input.diff ?? ''))
    .digest('hex')
}
