import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { delimiter } from 'node:path'
import { join } from 'node:path'
import { dshHome } from './store.js'

export const GITHUB_API_HOST = 'api.github.com'
export const ANONYMOUS_RATE_LIMIT = 60
export const AUTHENTICATED_RATE_LIMIT = 5000

// The token is optional. It is read for every request so replacing the file
// takes effect without restarting the Host.
const TOKEN_ENVIRONMENT = ['DSH_INSTALLER_GITHUB_TOKEN', 'GITHUB_TOKEN']
const MIN_TOKEN_LENGTH = 20
const MAX_TOKEN_LENGTH = 4096

/**
 * The optional token file. Its parent directory is the same private installer
 * directory as registry.json.
 * @param {string} [home] - DSH home directory.
 * @returns {string} Absolute token path.
 */
export function githubTokenPath(home = dshHome()) {
  return join(home, 'dk-dsh-installer', 'github-token')
}

/**
 * Trim an operator-supplied token and reject values that cannot be a GitHub
 * token. There is deliberately no prefix allowlist: GitHub has changed token
 * formats before and will again.
 * @param {unknown} value - Raw file or environment value.
 * @returns {string | undefined} Usable token.
 */
export function validGithubToken(value) {
  if (typeof value !== 'string') return undefined
  const token = value.trim()
  if (token.length < MIN_TOKEN_LENGTH || token.length > MAX_TOKEN_LENGTH) return undefined
  // Header values must be printable ASCII; this also rejects a pasted URL,
  // an embedded newline and other accidental clipboard content.
  if (!/^[\x21-\x7e]+$/.test(token)) return undefined
  if (/^https?:\/\//i.test(token)) return undefined
  return token
}

// The credential helper works even on gh releases predating `gh auth token`.
// Request exactly github.com; never log stdout, stderr or the subprocess error.
function cliToken(env) {
  const path = [env.PATH, join(homedir(), '.local', 'bin')].filter(Boolean).join(delimiter)
  return new Promise((resolve) => {
    const child = execFile('gh', ['auth', 'git-credential', 'get'], {
      env: { ...env, PATH: path, GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1' },
      timeout: 3000, maxBuffer: 16384, windowsHide: true,
    }, (error, stdout) => resolve(error ? undefined : /^password=([^\r\n]+)$/m.exec(stdout)?.[1]))
    child.stdin.on('error', () => resolve(undefined))
    child.stdin.end('protocol=https\nhost=github.com\n\n')
  })
}

/**
 * Resolve the configured token. The file wins over the environment; whenever
 * a token is present but unusable, resolution degrades to anonymous requests
 * instead of sending a value GitHub would reject.
 * @param {{ tokenPath?: string, env?: Record<string, string | undefined>, readFileImpl?: typeof readFile, readCliToken?: typeof cliToken }} [options] - Test seams.
 * @returns {Promise<{ authenticated: boolean, token?: string, source?: 'file' | 'environment' | 'cli', reference?: string, invalid?: boolean }>} Resolution.
 */
export async function resolveGithubToken({
  tokenPath = githubTokenPath(),
  env = process.env,
  readFileImpl = readFile,
  readCliToken = cliToken,
} = {}) {
  let contents
  try {
    contents = await readFileImpl(tokenPath, 'utf8')
  } catch (error) {
    if (error?.code !== 'ENOENT') {
      return { authenticated: false, source: 'file', reference: tokenPath, invalid: true }
    }
  }
  if (contents !== undefined) {
    const token = validGithubToken(contents)
    if (token === undefined) {
      return { authenticated: false, source: 'file', reference: tokenPath, invalid: true }
    }
    return { authenticated: true, token, source: 'file', reference: tokenPath }
  }
  for (const name of TOKEN_ENVIRONMENT) {
    const token = validGithubToken(env?.[name])
    if (token !== undefined) return { authenticated: true, token, source: 'environment', reference: name }
  }
  if (TOKEN_ENVIRONMENT.some((name) => env?.[name]?.trim())) return { authenticated: false, invalid: true }
  try {
    const token = validGithubToken(await readCliToken(env))
    if (token) return { authenticated: true, token, source: 'cli', reference: 'gh' }
  } catch {
    // Missing, logged out or inaccessible CLI: keep anonymous access available.
  }
  return { authenticated: false }
}

/**
 * Strip the token from a resolution so it can be returned by the page API.
 * The reference is a path or an environment variable name, never the secret.
 * @param {{ authenticated?: boolean, source?: string, reference?: string, invalid?: boolean }} resolution - Resolution.
 * @returns {{ authenticated: boolean, source?: string, reference?: string, invalid?: boolean, anonymousLimit: number, authenticatedLimit: number }} Safe status.
 */
export function publicGithubAuth(resolution = {}) {
  return {
    authenticated: resolution.authenticated === true,
    ...(resolution.source === undefined ? {} : { source: resolution.source }),
    ...(resolution.reference === undefined ? {} : { reference: resolution.reference }),
    ...(resolution.invalid === true ? { invalid: true } : {}),
    anonymousLimit: ANONYMOUS_RATE_LIMIT,
    authenticatedLimit: AUTHENTICATED_RATE_LIMIT,
  }
}

/** @returns {ReturnType<typeof publicGithubAuth>} Anonymous status. */
export function anonymousGithubAuth() {
  return publicGithubAuth({ authenticated: false })
}

/** @returns {Promise<ReturnType<typeof publicGithubAuth>>} Current status without the token. */
export async function githubAuthStatus() {
  return publicGithubAuth(await resolveGithubToken())
}

/** @param {unknown} input @returns {URL | undefined} */
function requestUrl(input) {
  try {
    if (typeof input === 'string') return new URL(input)
    if (typeof URL === 'function' && input instanceof URL) return new URL(input.href)
    if (input !== null && typeof input === 'object' && typeof input.url === 'string') return new URL(input.url)
  } catch {
    // An unparsable input is not a GitHub API request; pass it through.
  }
  return undefined
}

/** @param {unknown} input @returns {boolean} */
function isGithubApiRequest(input) {
  const url = requestUrl(input)
  return url !== undefined
    && url.protocol === 'https:'
    && url.hostname === GITHUB_API_HOST
    && (url.port === '' || url.port === '443')
}

/** @param {Headers} headers @param {string} token @returns {Headers} */
function withAuthorization(headers, token) {
  headers.set('authorization', `Bearer ${token}`)
  return headers
}

/**
 * Wrap a fetch implementation so only GitHub API requests carry the optional
 * token. Every other host, including tarball and build-artifact URLs, is
 * passed through untouched.
 * @param {typeof fetch} baseFetch - Underlying fetch.
 * @param {{ resolveToken?: () => Promise<{ authenticated?: boolean, token?: string }> }} [options] - Token resolver.
 * @returns {typeof fetch} Wrapped fetch.
 */
export function authenticatedGithubFetch(baseFetch, { resolveToken } = {}) {
  if (typeof baseFetch !== 'function') throw new TypeError('a fetch implementation is required')
  const resolve = typeof resolveToken === 'function' ? resolveToken : () => resolveGithubToken()
  return async function githubFetch(input, init) {
    if (!isGithubApiRequest(input)) return baseFetch(input, init)
    let token
    try {
      const resolution = await resolve()
      if (resolution?.authenticated === true && typeof resolution.token === 'string') token = resolution.token
    } catch {
      // A failed token lookup must not block anonymous access.
    }
    if (token === undefined) return baseFetch(input, init)

    if (typeof Request === 'function' && input instanceof Request) {
      const headers = new Headers(input.headers)
      if (init?.headers !== undefined) {
        for (const [name, value] of new Headers(init.headers)) headers.set(name, value)
      }
      withAuthorization(headers, token)
      return baseFetch(new Request(input, { ...init, headers }))
    }
    return baseFetch(input, { ...init, headers: withAuthorization(new Headers(init?.headers), token) })
  }
}

/**
 * A fetch wrapper plus the matching page status. The resolver is shared so a
 * rotated file is visible on the next request and on the next status read.
 * @param {{ fetch?: typeof fetch, tokenPath?: string, env?: Record<string, string | undefined>, readFileImpl?: typeof readFile }} [options] - Test seams.
 * @returns {{ fetch: typeof fetch, status: () => Promise<ReturnType<typeof publicGithubAuth>> }} Authentication facade.
 */
export function createGithubAuth(options = {}) {
  const { fetch: baseFetch = globalThis.fetch, ...tokenOptions } = options
  return {
    fetch: authenticatedGithubFetch(baseFetch, {
      resolveToken: () => resolveGithubToken(tokenOptions),
    }),
    async status() {
      return publicGithubAuth(await resolveGithubToken(tokenOptions))
    },
  }
}
