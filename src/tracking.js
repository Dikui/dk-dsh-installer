import { createHash } from 'node:crypto'
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { isFullCommit } from './installer-update.js'
import { isInside } from './model.js'

const API = 'https://api.github.com'
const MAX_JSON_BYTES = 32 * 1024 * 1024
const MAX_TREE_BYTES = 256 * 1024 * 1024
const MAX_TREE_ENTRIES = 6000
const BLOB_CONCURRENCY = 6

/**
 * A tracking transport/validation failure with a stable reason code. Operations
 * translate it into the persisted check state or an OperationError.
 */
export class TrackingError extends Error {
  /**
   * @param {string} code - Stable reason code.
   * @param {string} detail - Operator-facing detail.
   * @param {{ resetAt?: string }} [extra] - Rate-limit recovery time.
   */
  constructor(code, detail, extra = {}) {
    super(detail)
    this.name = 'TrackingError'
    this.code = code
    this.detail = detail
    if (extra.resetAt !== undefined) this.resetAt = extra.resetAt
  }
}

/**
 * Parse a package manifest repository field into a public GitHub owner/repo.
 * Only public HTTPS/SSH/GitHub shorthand values are accepted; the result is
 * still a suggestion the user has to confirm.
 * @param {unknown} value - `repository` field or user input.
 * @returns {string | undefined} `owner/repo`.
 */
export function githubRepository(value) {
  let raw = value
  if (raw !== null && typeof raw === 'object' && !Array.isArray(raw)) raw = raw.url
  if (typeof raw !== 'string') return undefined
  const input = raw.trim()
  if (input.length === 0) return undefined
  const candidates = []
  for (const value of [input, input.replace(/^git\+/, '')]) {
    candidates.push(value)
    const shorthand = /^github:([^/]+)\/([^/#\s]+?)(?:\.git)?(?:#.*)?$/i.exec(value)
    if (shorthand !== null) candidates.push(`${shorthand[1]}/${shorthand[2]}`)
    const https = /^https?:\/\/(?:www\.)?github\.com\/([^/]+)\/([^/#\s?]+?)(?:\.git)?(?:[/?#].*)?$/i.exec(value)
    if (https !== null) candidates.push(`${https[1]}/${https[2]}`)
    const scp = /^git@github\.com:([^/]+)\/([^/\s]+?)(?:\.git)?$/i.exec(value)
    if (scp !== null) candidates.push(`${scp[1]}/${scp[2]}`)
    const ssh = /^ssh:\/\/git@github\.com(?::22)?\/([^/]+)\/([^/\s]+?)(?:\.git)?$/i.exec(value)
    if (ssh !== null) candidates.push(`${ssh[1]}/${ssh[2]}`)
    const git = /^git:\/\/github\.com\/([^/]+)\/([^/\s]+?)(?:\.git)?$/i.exec(value)
    if (git !== null) candidates.push(`${git[1]}/${git[2]}`)
  }
  for (const candidate of candidates) {
    const normalized = candidate.replace(/\.git$/i, '').trim()
    if (!/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]+$/.test(normalized)) continue
    const [, name] = normalized.split('/')
    if (name === '.' || name === '..') continue
    return normalized
  }
  return undefined
}

/** @param {string} repository @param {string} suffix @returns {string} Validated API URL. */
function apiUrl(repository, suffix) {
  return `${API}/repos/${repository}/${suffix}`
}

/** @param {Record<string, any>} headers @returns {Record<string, string>} */
function requestHeaders(headers = {}) {
  return {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'dk-dsh-installer',
    ...headers,
  }
}

/** @param {Response} response @returns {string | undefined} Recovery time as ISO text. */
function rateLimitReset(response) {
  const value = response.headers?.get?.('x-ratelimit-reset')
  if (typeof value === 'string' && /^\d+$/.test(value)) {
    const date = new Date(Number(value) * 1000)
    if (!Number.isNaN(date.getTime())) return date.toISOString()
  }
  const retryAfter = response.headers?.get?.('retry-after')
  if (typeof retryAfter === 'string' && /^\d+$/.test(retryAfter)) {
    return new Date(Date.now() + Number(retryAfter) * 1000).toISOString()
  }
  return undefined
}

/**
 * Include a fetch cause in the detail so a certificate-chain failure stays
 * recognisable after the transport error is wrapped. Node reports most TLS
 * failures as `fetch failed` with the OpenSSL text only in `cause`.
 * @param {unknown} error - Transport failure.
 * @returns {string} Message plus nested cause text.
 */
function networkErrorDetail(error) {
  if (!(error instanceof Error)) return String(error)
  const cause = error.cause
  if (cause === undefined || cause === null) return error.message
  const text = cause instanceof Error
    ? [cause.message, cause.code].filter((part) => typeof part === 'string' && part.length > 0).join(' ')
    : String(cause)
  return text.length > 0 ? `${error.message}: ${text}` : error.message
}

/** @param {unknown} value @returns {boolean} Whether the value is an AbortSignal. */
function isAbortSignal(value) {
  return typeof AbortSignal === 'function' && value instanceof AbortSignal
}

/** @param {unknown} reason @returns {Error} An Error suitable for throwing. */
function abortReason(reason) {
  return reason instanceof Error ? reason : new DOMException('This operation was aborted', 'AbortError')
}

/**
 * Settle like `promise`, but reject as soon as `signal` aborts. Fetch
 * implementations are expected to reject on abort themselves; this guard keeps
 * a stalled transport from outliving a cancellation even if they do not.
 * @template T
 * @param {Promise<T>} promise - Work to wait for.
 * @param {AbortSignal} signal - Cancellation signal.
 * @returns {Promise<T>} Settled promise.
 */
function untilAborted(promise, signal) {
  if (signal.aborted) {
    promise.catch(() => {})
    return Promise.reject(abortReason(signal.reason))
  }
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      promise.catch(() => {})
      reject(abortReason(signal.reason))
    }
    signal.addEventListener('abort', onAbort, { once: true })
    promise.then(
      (value) => { signal.removeEventListener('abort', onAbort); resolve(value) },
      (error) => { signal.removeEventListener('abort', onAbort); reject(error) },
    )
  })
}

/**
 * Read one JSON document from `api.github.com`, distinguishing an exhausted
 * anonymous quota from an ordinary HTTP or transport failure.
 *
 * One deadline covers the request headers and the whole body read, so a server
 * that stalls before or during the body cannot hang the call. The caller's
 * signal is forwarded to fetch; cancellation also stops waiting on a fetch
 * implementation that ignores it, and releases the response body.
 * @param {typeof fetch} fetchGitHub - Fetch implementation.
 * @param {string} url - API URL.
 * @param {{ timeoutMs: number, headers?: Record<string, string>, signal?: AbortSignal }} options - Request options.
 * @returns {Promise<any>} Parsed JSON value.
 */
async function requestJson(fetchGitHub, url, { timeoutMs, headers = {}, signal }) {
  const callSignal = isAbortSignal(signal) ? signal : undefined
  if (callSignal?.aborted) throw abortReason(callSignal.reason)
  const timeout = AbortSignal.timeout(timeoutMs)
  const combined = callSignal === undefined ? timeout : AbortSignal.any([callSignal, timeout])
  const failure = (error) => {
    if (callSignal?.aborted) return abortReason(callSignal.reason)
    if (timeout.aborted || error?.name === 'TimeoutError') {
      return new TrackingError('tracking-timeout', `${url}: GitHub API request timed out`)
    }
    return new TrackingError('tracking-network', `${url}: ${networkErrorDetail(error)}`)
  }
  let response
  try {
    response = await untilAborted(Promise.resolve().then(() => fetchGitHub(url, {
      headers: requestHeaders(headers),
      redirect: 'error',
      signal: combined,
    })), combined)
  } catch (error) {
    throw failure(error)
  }
  const declared = Number(response.headers?.get?.('content-length'))
  if (Number.isFinite(declared) && declared > MAX_JSON_BYTES) {
    cancelBody(response)
    throw new TrackingError('tracking-too-large', `${url}: response is too large`)
  }
  let text
  try {
    text = await untilAborted(response.text(), combined)
  } catch (error) {
    cancelBody(response)
    throw failure(error)
  }
  if (!response.ok) {
    const resetAt = rateLimitReset(response)
    const remaining = response.headers?.get?.('x-ratelimit-remaining')
    const limited = (response.status === 403 || response.status === 429)
      && (remaining === '0' || /rate limit|secondary rate/i.test(text))
    if (limited) {
      throw new TrackingError('rate-limited', `${url}: GitHub API rate limit reached (HTTP ${response.status})`, { resetAt })
    }
    throw new TrackingError('tracking-http', `${url}: GitHub returned HTTP ${response.status}`)
  }
  if (text.length > MAX_JSON_BYTES) throw new TrackingError('tracking-too-large', `${url}: response is too large`)
  try {
    return JSON.parse(text)
  } catch {
    throw new TrackingError('tracking-invalid-response', `${url}: GitHub did not return JSON`)
  }
}

/**
 * Resolve a branch to its full commit through the API. This is the only place
 * a branch is followed; installation uses the SHA recorded by a check.
 * @param {typeof fetch} fetchGitHub - Fetch implementation.
 * @param {string} repository - `owner/repo`.
 * @param {string} branch - Branch name.
 * @param {number} timeoutMs - Per-request timeout.
 * @param {{ signal?: AbortSignal }} [options] - Cancellation options.
 * @returns {Promise<string>} Full commit SHA.
 */
export async function resolveTrackingBranch(fetchGitHub, repository, branch, timeoutMs, { signal } = {}) {
  const refPath = branch.split('/').map((part) => encodeURIComponent(part)).join('/')
  const value = await requestJson(fetchGitHub, apiUrl(repository, `git/ref/heads/${refPath}`), { timeoutMs, signal })
  const sha = value?.object?.sha
  if (value?.object?.type !== 'commit' || !isFullCommit(sha)) {
    throw new TrackingError('tracking-invalid-response', `${repository}@${branch}: GitHub did not return a full commit`)
  }
  return sha
}

/** @param {any} value @returns {any} Decoded root package manifest. */
function decodeManifest(value) {
  if (value !== null && typeof value === 'object' && typeof value.content !== 'string') {
    if (typeof value.name === 'string' && typeof value.version === 'string') return value
    throw new TrackingError('tracking-invalid-response', 'GitHub did not return the root package.json')
  }
  if (value === null || typeof value !== 'object' || typeof value.content !== 'string') {
    throw new TrackingError('tracking-invalid-response', 'GitHub did not return the root package.json')
  }
  if ((value.encoding ?? 'base64') !== 'base64') {
    throw new TrackingError('tracking-invalid-response', 'GitHub returned an unsupported manifest encoding')
  }
  const text = Buffer.from(value.content.replace(/\s+/g, ''), 'base64').toString('utf8')
  try {
    return JSON.parse(text)
  } catch {
    throw new TrackingError('tracking-invalid-response', 'GitHub returned an invalid package.json')
  }
}

/**
 * Read the root package manifest at one exact commit through the contents API.
 * @param {typeof fetch} fetchGitHub - Fetch implementation.
 * @param {string} repository - `owner/repo`.
 * @param {string} sha - Full commit SHA.
 * @param {number} timeoutMs - Per-request timeout.
 * @param {{ signal?: AbortSignal }} [options] - Cancellation options.
 * @returns {Promise<any>} Package manifest.
 */
export async function readTrackingManifest(fetchGitHub, repository, sha, timeoutMs, { signal } = {}) {
  if (!isFullCommit(sha)) throw new TrackingError('invalid-request', 'a full commit is required')
  const value = await requestJson(fetchGitHub, apiUrl(repository, `contents/package.json?ref=${sha}`), {
    timeoutMs,
    headers: { Accept: 'application/vnd.github+json' },
    signal,
  })
  return decodeManifest(value)
}

/** @param {unknown} value @returns {string | undefined} Safe package-relative path. */
function relativePath(value) {
  if (typeof value !== 'string' || value.length === 0 || value.length > 1024) return undefined
  if (value.includes('\\') || value.includes('\0')) return undefined
  const parts = value.split('/')
  if (parts.some((part) => part.length === 0 || part === '.' || part === '..')) return undefined
  return parts.join('/')
}

/** @param {Buffer} buffer @returns {string} Git blob SHA-1. */
function gitBlobSha(buffer) {
  return createHash('sha1').update(`blob ${buffer.length}\0`).update(buffer).digest('hex')
}

/**
 * Read the recursive tree at one exact commit. Only regular blobs are
 * supported: symlinks and submodules would escape the validated package root.
 * @param {typeof fetch} fetchGitHub - Fetch implementation.
 * @param {string} repository - `owner/repo`.
 * @param {string} sha - Full commit SHA.
 * @param {number} timeoutMs - Per-request timeout.
 * @param {{ signal?: AbortSignal }} [options] - Cancellation options.
 * @returns {Promise<Array<{ path: string, mode: string, sha: string, size?: number }>>} Blob entries.
 */
export async function readTrackingTree(fetchGitHub, repository, sha, timeoutMs, { signal } = {}) {
  if (!isFullCommit(sha)) throw new TrackingError('invalid-request', 'a full commit is required')
  const value = await requestJson(fetchGitHub, apiUrl(repository, `git/trees/${sha}?recursive=1`), { timeoutMs, signal })
  if (value?.truncated === true) {
    throw new TrackingError('tracking-tree-truncated', 'GitHub truncated the commit tree; this repository is too large')
  }
  if (!Array.isArray(value?.tree)) {
    throw new TrackingError('tracking-invalid-response', 'GitHub did not return a commit tree')
  }
  const entries = []
  const seen = new Set()
  let total = 0
  for (const raw of value.tree) {
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) continue
    if (raw.type === 'tree') continue
    if (raw.type === 'commit' || raw.mode === '160000') {
      throw new TrackingError('tracking-submodule', `${raw.path ?? 'a submodule'} is a submodule, which is not supported`)
    }
    if (raw.mode === '120000') {
      throw new TrackingError('tracking-symlink', `${raw.path ?? 'a symlink'} is a symlink, which is not supported`)
    }
    if (raw.type !== 'blob' || !['100644', '100755'].includes(raw.mode) || !isFullCommit(raw.sha)) continue
    const path = relativePath(raw.path)
    if (path === undefined) throw new TrackingError('tracking-path-invalid', `${raw.path}: unsafe tree path`)
    if (seen.has(path)) throw new TrackingError('tracking-tree-invalid', `${path}: duplicate tree path`)
    seen.add(path)
    const size = typeof raw.size === 'number' && raw.size >= 0 ? raw.size : undefined
    if (size !== undefined) total += size
    entries.push({ path, mode: raw.mode, sha: raw.sha, ...(size === undefined ? {} : { size }) })
    if (entries.length > MAX_TREE_ENTRIES || total > MAX_TREE_BYTES) {
      throw new TrackingError('tracking-too-large', 'the commit tree is too large to download')
    }
  }
  if (entries.length === 0) throw new TrackingError('tracking-tree-invalid', 'the commit tree has no files')
  return entries
}

/** @param {string} blobDir @param {string} sha @returns {string} Cache path. */
function blobPath(blobDir, sha) {
  return join(blobDir, sha)
}

/**
 * Return a cached blob only when its content still matches the tree entry.
 * @param {string} path - Cache path.
 * @param {{ sha: string, size?: number }} entry - Tree entry.
 * @returns {Promise<Buffer | undefined>} Verified content.
 */
async function cachedBlob(path, entry) {
  let buffer
  try {
    const info = await stat(path)
    if (!info.isFile() || (entry.size !== undefined && info.size !== entry.size)) return undefined
    buffer = await readFile(path)
  } catch {
    return undefined
  }
  return gitBlobSha(buffer) === entry.sha ? buffer : undefined
}

/**
 * Fingerprint of a blob that is already cached. Every known-size fingerprint
 * is credited at the start so `done` never ends below `total`.
 * @param {Array<{ sha: string, size?: number }>} entries - Tree entries.
 * @returns {{ total: number, known: Set<string> }} Expected byte total and cached fingerprints.
 */
function progressBaseline(entries) {
  const known = new Set()
  let total = 0
  for (const entry of entries) {
    if (typeof entry.size === 'number' && entry.size >= 0) {
      const key = `${entry.sha}:${entry.size}`
      if (!known.has(key)) {
        known.add(key)
        total += entry.size
      }
    }
  }
  return { total, known }
}

/** @param {unknown} onProgress @param {number} done @param {number} total @param {object} [entry] @returns {void} */
function notifyProgress(onProgress, done, total, entry) {
  if (typeof onProgress !== 'function') return
  try {
    onProgress(done, total, entry)
  } catch {
    // A progress observer must never break or slow the download.
  }
}

/**
 * Cancel a response body without ever waiting on a transport that does not
 * settle `cancel()`. The returned promise is safe to ignore.
 * @param {Response} response - Response whose body is no longer needed.
 * @returns {void}
 */
function cancelBody(response) {
  try {
    const result = response?.body?.cancel?.()
    if (result !== undefined) Promise.resolve(result).catch(() => {})
  } catch {
    // A body that is already closed or errored needs no cancellation.
  }
}

/**
 * Download every missing blob for a tree into the content-addressed cache.
 * Verified blobs are kept across failed installs, so retrying the same SHA does
 * not download them again.
 *
 * Cancellation (the caller's signal) aborts every request in flight and stops
 * scheduling immediately. A fatal failure (rate limit, HTTP error, invalid or
 * mismatched blob) also stops scheduling; requests already in flight finish and
 * keep their verified blobs. With `retryNetwork`, a `tracking-network` or
 * `tracking-timeout` failure only queues the blob for the single retry pass
 * (up to `BLOB_CONCURRENCY` entries) while the other workers keep going; those
 * blobs are retried one at a time afterwards with the original timeout.
 * @param {typeof fetch} fetchGitHub - Fetch implementation.
 * @param {string} repository - `owner/repo`.
 * @param {Array<{ path: string, sha: string, size?: number }>} entries - Tree entries.
 * @param {string} blobDir - Cache directory.
 * @param {number} timeoutMs - Per-request timeout.
 * @param {{
 *   retryNetwork?: boolean,
 *   signal?: AbortSignal,
 *   onProgress?: (done: number, total: number, entry?: { path: string, sha: string }) => void,
 *   concurrency?: number,
 * }} [options] - Remote branch retries, cancellation, progress and worker count.
 * @returns {Promise<void>} Resolves when every blob is verified and stored.
 */
export async function downloadTrackingBlobs(fetchGitHub, repository, entries, blobDir, timeoutMs, {
  retryNetwork = false,
  signal,
  onProgress,
  concurrency = BLOB_CONCURRENCY,
} = {}) {
  const callSignal = isAbortSignal(signal) ? signal : undefined
  if (callSignal?.aborted) throw abortReason(callSignal.reason)
  await mkdir(blobDir, { recursive: true, mode: 0o700 })
  if (callSignal?.aborted) throw abortReason(callSignal.reason)

  const { total } = progressBaseline(entries)
  const credited = new Set()
  let done = 0
  const credit = (entry) => {
    if (typeof entry.size !== 'number' || entry.size < 0) return
    const key = `${entry.sha}:${entry.size}`
    if (credited.has(key)) return
    credited.add(key)
    done += entry.size
  }
  const report = (entry) => notifyProgress(onProgress, done, total, entry)
  report()

  const requestAbort = new AbortController()
  const abortRequests = (reason) => {
    if (!requestAbort.signal.aborted) requestAbort.abort(reason)
  }
  const onCallerAbort = () => abortRequests(abortReason(callSignal.reason))
  if (callSignal !== undefined) callSignal.addEventListener('abort', onCallerAbort, { once: true })
  const requestSignal = requestAbort.signal

  const limit = Math.max(1, Math.min(concurrency, entries.length))
  const retryable = (error) => ['tracking-network', 'tracking-timeout'].includes(error?.code)
  let next = 0
  let firstError
  let halted = false
  const pendingEntries = []
  const worker = async () => {
    // `halted` only stops new entries from being taken after a fatal failure;
    // requests already in flight finish (unless the caller cancelled, which
    // aborts them via `requestSignal`) so their verified blobs reach the cache.
    while (!requestSignal.aborted && !halted && next < entries.length) {
      const entry = entries[next]
      next += 1
      const path = blobPath(blobDir, entry.sha)
      try {
        if (await cachedBlob(path, entry) !== undefined) {
          credit(entry)
          report(entry)
          continue
        }
        if (requestSignal.aborted) break
        const url = apiUrl(repository, `git/blobs/${entry.sha}`)
        // Large base64 responses can time out while reading the body. Retry
        // only this immutable blob, never a rate limit or invalid response.
        const value = await requestJson(fetchGitHub, url, { timeoutMs, signal: requestSignal })
        if (requestSignal.aborted) break
        if (value === null || typeof value !== 'object' || typeof value.content !== 'string') {
          throw new TrackingError('tracking-invalid-response', `${entry.path}: GitHub did not return a blob`)
        }
        if ((value.encoding ?? 'base64') !== 'base64') {
          throw new TrackingError('tracking-invalid-response', `${entry.path}: GitHub returned an unsupported blob encoding`)
        }
        const buffer = Buffer.from(value.content.replace(/\s+/g, ''), 'base64')
        if ((typeof value.sha === 'string' && value.sha !== entry.sha)
          || (typeof value.size === 'number' && value.size !== buffer.length)
          || gitBlobSha(buffer) !== entry.sha) {
          throw new TrackingError('tracking-checksum', `${entry.path}: content does not match its commit checksum`)
        }
        const temporary = `${path}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`
        await writeFile(temporary, buffer, { mode: 0o600 })
        await rename(temporary, path)
        credit({ ...entry, size: entry.size ?? buffer.length })
        report(entry)
      } catch (error) {
        if (requestSignal.aborted) continue
        if (retryNetwork && pendingEntries.length < BLOB_CONCURRENCY && retryable(error)) {
          // Retried alone after the pass; this worker goes on to the next entry.
          pendingEntries.push(entry)
          continue
        }
        // A fatal failure: record it and stop taking new entries; in-flight
        // requests settle and keep their verified blobs. The worker that hit
        // the failure leaves the pool instead of pulling another entry.
        firstError ??= error
        // A 5xx for one immutable object need not invalidate the rest of a
        // self-update. Finish populating the cache so retry fetches only gaps.
        if (!callSignal && !retryNetwork && error.code === 'tracking-http' && /HTTP 5\d\d/.test(error.detail)) continue
        halted = true
        break
      }
    }
  }
  try {
    await Promise.all(Array.from({ length: limit }, worker))
  } finally {
    if (callSignal !== undefined) callSignal.removeEventListener('abort', onCallerAbort)
  }
  if (callSignal?.aborted) throw abortReason(callSignal.reason)
  if (firstError !== undefined) throw firstError
  // Do not compete with the other workers for bandwidth on the retry; the
  // retry uses the original per-request timeout and continues progress from
  // the bytes verified so far.
  let beforeRetries = done
  for (const entry of pendingEntries) {
    if (callSignal?.aborted) throw abortReason(callSignal.reason)
    const base = beforeRetries
    await downloadTrackingBlobs(fetchGitHub, repository, [entry], blobDir, timeoutMs, {
      ...(callSignal === undefined ? {} : { signal: callSignal }),
      concurrency: 1,
      onProgress: (bytes, _total, retriedEntry) => notifyProgress(onProgress, Math.min(total, base + bytes), total, retriedEntry),
    })
    beforeRetries += entry.size ?? 0
  }
}

/**
 * Recreate a commit tree from verified cached blobs in an empty directory.
 * Every destination path is checked to stay inside the package root.
 * @param {Array<{ path: string, mode: string, sha: string }>} entries - Tree entries.
 * @param {string} blobDir - Content-addressed blob cache.
 * @param {string} destination - Empty directory.
 * @returns {Promise<string>} The package root.
 */
export async function materializeTrackingTree(entries, blobDir, destination) {
  const root = resolve(destination)
  for (const entry of entries) {
    const target = resolve(root, entry.path)
    if (!isInside(root, target)) throw new TrackingError('tracking-path-invalid', `${entry.path}: path escapes the package root`)
    await mkdir(dirname(target), { recursive: true, mode: 0o700 })
    const buffer = await readFile(blobPath(blobDir, entry.sha)).catch(() => undefined)
    if (buffer === undefined) throw new TrackingError('tracking-blob-missing', `${entry.path}: verified blob is missing from the cache`)
    await writeFile(target, buffer, { mode: entry.mode === '100755' ? 0o755 : 0o644 })
  }
  return root
}

/**
 * Cache root for verified Git blobs. It lives next to the registry and is
 * shared by every profile on this machine.
 * @param {string} registryPath - Registry file path.
 * @returns {string} Absolute cache directory.
 */
export function trackingCacheRoot(registryPath) {
  return join(dirname(registryPath), 'tracking-cache', 'blobs')
}

/**
 * Remove a temporary materialization directory after packaging.
 * @param {string | undefined} path - Temporary directory.
 * @returns {Promise<void>} Cleanup completion.
 */
export async function removeTrackingTree(path) {
  if (path === undefined) return
  await rm(path, { recursive: true, force: true }).catch(() => {})
}
