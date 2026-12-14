import manifest from '../package.json' with { type: 'json' }

export const INSTALLER_PACKAGE = manifest.name
export const INSTALLER_VERSION = manifest.version
export const INSTALLER_COMMIT = isFullCommit(manifest.dshInstallerCommit) ? manifest.dshInstallerCommit : undefined
export const INSTALLER_REPOSITORY = 'Dikui/dk-dsh-installer'
const MAIN = 'refs/heads/main'
const MAX_RESPONSE_BYTES = 64 * 1024
const TIMEOUT_MS = 8000

export function isFullCommit(value) {
  return typeof value === 'string' && value.length === 40 && /^[a-f0-9]{40}$/.test(value) && /[1-9a-f]/.test(value)
}

/**
 * The legacy pinned Git spec. Self-updates now install a verified local
 * archive, but the helper stays available to callers that pinned this spec.
 * @param {string} commit - Full commit id.
 * @returns {string} `github:` spec.
 */
export function pinnedInstallerSpec(commit) {
  return `github:${INSTALLER_REPOSITORY}#${commit}`
}

// Compare SemVer precedence, including prereleases, ignoring any build metadata.
const number = /^(?:0|[1-9]\d*)$/
function parseVersion(value) {
  if (typeof value !== 'string' || value.length > 256) return undefined
  const match = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/.exec(value)
  if (!match || match[0] !== value) return undefined
  const prerelease = match[4]?.split('.') ?? []
  if (prerelease.some((part) => /^\d+$/.test(part) && !number.test(part))) return undefined
  return { core: match.slice(1, 4), prerelease }
}

export function compareVersions(left, right) {
  const a = parseVersion(left)
  const b = parseVersion(right)
  if (!a || !b) throw new Error('invalid Installer package version')
  const compare = (x, y) => x > y ? 1 : x < y ? -1 : 0
  const numeric = (x, y) => compare(x.length, y.length) || compare(x, y)
  for (const i of [0, 1, 2]) {
    const order = numeric(a.core[i], b.core[i])
    if (order) return order
  }
  if (!a.prerelease.length || !b.prerelease.length) return compare(!a.prerelease.length, !b.prerelease.length)
  for (let i = 0; i < Math.min(a.prerelease.length, b.prerelease.length); i += 1) {
    const x = a.prerelease[i]
    const y = b.prerelease[i]
    const nx = number.test(x)
    const ny = number.test(y)
    const order = nx && ny ? numeric(x, y) : compare(ny, nx) || compare(x, y)
    if (order) return order
  }
  return compare(a.prerelease.length, b.prerelease.length)
}

async function getJson(fetchInstaller, url, signal, headers = {}) {
  const response = await fetchInstaller(url, {
    signal,
    redirect: 'error',
    headers: { Accept: 'application/json', ...headers },
  })
  if (!response.ok) {
    await response.body?.cancel()
    throw new Error(`GitHub returned HTTP ${response.status}`)
  }
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let size = 0
  let text = ''
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) return JSON.parse(text + decoder.decode())
      size += value.byteLength
      if (size > MAX_RESPONSE_BYTES) throw new Error('GitHub response is too large')
      text += decoder.decode(value, { stream: true })
    }
  } finally {
    await reader.cancel()
  }
}

export async function compareInstallerCommits(fetchInstaller, base, head) {
  if (!isFullCommit(base) || !isFullCommit(head)) throw new Error('Invalid Installer revision')
  // GitHub only sends file patches on page one. The comparison status spans all pages.
  const url = `https://api.github.com/repos/${INSTALLER_REPOSITORY}/compare/${base}...${head}?per_page=1&page=2`
  const result = await getJson(fetchInstaller, url, AbortSignal.timeout(TIMEOUT_MS))
  if (result?.base_commit?.sha !== base || !['ahead', 'behind', 'diverged'].includes(result.status)) {
    throw new Error('Invalid Installer commit comparison')
  }
  return result.status
}

/**
 * Decode a `contents` API payload. The API normally returns base64 in a JSON
 * envelope; accepting a plain manifest as well keeps a raw-response mock and a
 * future `Accept: application/vnd.github.raw` variant working.
 * @param {any} value - Parsed contents response.
 * @returns {any} Package manifest.
 */
function decodeContentsManifest(value) {
  if (value !== null && typeof value === 'object' && typeof value.content !== 'string') {
    if (typeof value.name === 'string' && typeof value.version === 'string') return value
    throw new Error('GitHub did not return the Installer package.json')
  }
  if (value === null || typeof value !== 'object' || typeof value.content !== 'string') {
    throw new Error('GitHub did not return the Installer package.json')
  }
  const encoding = value.encoding ?? 'base64'
  if (encoding !== 'base64') throw new Error(`GitHub returned an unsupported content encoding: ${String(encoding)}`)
  let text
  try {
    text = Buffer.from(value.content.replace(/\s+/g, ''), 'base64').toString('utf8')
  } catch {
    throw new Error('GitHub returned an invalid base64 package.json')
  }
  try {
    return JSON.parse(text)
  } catch {
    throw new Error('GitHub returned an invalid package.json')
  }
}

/**
 * Read the Installer's current commit and manifest.
 *
 * Both requests stay on api.github.com: the previous implementation read
 * package.json from raw.githubusercontent.com, which is commonly intercepted
 * separately from the API host.
 * @param {typeof fetch} fetchInstaller - Fetch implementation.
 * @returns {Promise<{ commit: string, manifest: any }>} Upstream facts.
 */
export async function readUpstreamInstaller(fetchInstaller) {
  const signal = AbortSignal.timeout(TIMEOUT_MS)
  const tip = await getJson(fetchInstaller, `https://api.github.com/repos/${INSTALLER_REPOSITORY}/git/ref/heads/main`, signal)
  const commit = tip?.object?.sha
  if (tip?.ref !== MAIN || tip?.object?.type !== 'commit' || !isFullCommit(commit)) {
    throw new Error('GitHub did not return a full Installer main commit')
  }
  const contents = await getJson(
    fetchInstaller,
    `https://api.github.com/repos/${INSTALLER_REPOSITORY}/contents/package.json?ref=${commit}`,
    signal,
    { Accept: 'application/vnd.github+json' },
  )
  const packageJson = decodeContentsManifest(contents)
  if (packageJson?.name !== INSTALLER_PACKAGE) throw new Error('unexpected Installer package name')
  if (typeof packageJson.version !== 'string' || packageJson.version.length === 0) {
    throw new Error('the Installer manifest has no version')
  }
  return { commit, manifest: packageJson }
}
