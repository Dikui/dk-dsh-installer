import { createGithubAuth } from './src/github-auth.js'
import { createOperations, OperationError } from './src/operations.js'
import { openStore } from './src/store.js'

export const inject = ['connection']
export const ROUTE_BASE = '/api/dk-dsh-installer'

const MAX_BODY_BYTES = 256 * 1024
const HEADER = 'x-dk-dsh-installer'

/**
 * Register the same-origin JSON routes that back the installer page.
 * @param {any} ctx - Host context.
 */
export function apply(ctx) {
  const storePromise = openStore(ctx)
  // The token is optional and only ever attached to api.github.com. Both the
  // API and the Installer self-update use this wrapper; arbitrary tarball URLs
  // share fetchInstaller and pass through without credentials.
  const githubAuth = createGithubAuth()
  const ready = storePromise.then((store) => ({
    store,
    operations: createOperations(ctx, store, {
      fetchInstaller: githubAuth.fetch,
      fetchGitHub: githubAuth.fetch,
      githubAuth: githubAuth.status,
    }),
  }))
  ctx.effect(() => () => {
    void storePromise.then((store) => store.close()).catch(() => {})
  })

  const handlers = {
    list: (operations) => operations.list(),
    progress: (operations) => operations.progress(),
    cancel: (operations, body) => operations.cancel(body.id),
    dismiss: (operations, body) => operations.dismiss(body.id, body.resultId),
    register: (operations, body) => operations.register({
      url: body.url,
      path: body.path,
      source: body.source,
      branch: body.branch,
      buildCommand: body.buildCommand,
    }),
    remove: (operations, body) => operations.remove(body.id),
    'build-command': (operations, body) => operations.setBuildCommand(body.id, body.buildCommand),
    check: (operations, body) => operations.checkAll(body.recheckIds),
    'check-installer': (operations) => operations.checkInstaller(),
    'update-all': (operations) => operations.updateAll(),
    'update-installer': (operations, body) => operations.updateInstaller(body.commit, body.syncUnknown),
    install: (operations, body) => operations.install(body.id, body.replaceDevelopmentLink),
    uninstall: (operations, body) => operations.uninstall(body.id),
    scan: (operations) => operations.scan(),
    settings: (operations, body) => operations.settings(body.settings ?? body),
    'test-connection': (operations, body) => operations.testConnection({
      githubMode: body.githubMode,
      githubIp: body.githubIp, gitCaFile: body.gitCaFile, httpsProxy: body.httpsProxy,
    }),
    'tracking/list': (operations) => operations.trackingList(),
    'tracking/register': (operations, body) => operations.trackingRegister({
      packageName: body.packageName,
      repository: body.repository,
      branch: body.branch,
    }),
    'tracking/check': (operations, body) => operations.trackingCheck(body.packageName),
    'tracking/install': (operations, body) => operations.trackingInstall(body.packageName, body.sha),
  }

  for (const [name, handler] of Object.entries(handlers)) {
    ctx.effect(() => ctx.connection.fetch.register({
      path: `${ROUTE_BASE}/${name}`,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: (request) => dispatch(request, handler, ready, ctx),
    }))
  }
}

/**
 * Validate, run, and serialize one route request.
 * @param {Request} request - Fetch request.
 * @param {(operations: any, body: any) => Promise<any>} handler - Operation.
 * @param {Promise<{ operations: any }>} ready - Store/operations promise.
 * @param {any} ctx - Host context.
 * @returns {Promise<Response>} JSON response.
 */
async function dispatch(request, handler, ready, ctx) {
  if (request.method !== 'POST') return json({ ok: false, reason: 'method-not-allowed' }, 405)
  if (!isSameOriginJson(request)) return json({ ok: false, reason: 'forbidden' }, 403)
  let raw
  try {
    raw = await request.text()
  } catch {
    return json({ ok: false, reason: 'invalid-request' }, 400)
  }
  if (raw.length > MAX_BODY_BYTES) return json({ ok: false, reason: 'body-too-large' }, 413)
  let body
  try {
    body = raw.length === 0 ? {} : JSON.parse(raw)
  } catch {
    return json({ ok: false, reason: 'invalid-request' }, 400)
  }
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    return json({ ok: false, reason: 'invalid-request' }, 400)
  }

  try {
    const { operations } = await ready
    const result = await handler(operations, body)
    return json({ ok: true, ...result })
  } catch (error) {
    if (error instanceof OperationError) {
      return json({ ok: false, reason: error.code, detail: error.detail }, 400)
    }
    ctx.logger?.warn?.(`[dk-dsh-installer] ${error instanceof Error ? error.stack ?? error.message : String(error)}`)
    return json({
      ok: false,
      reason: 'operation-error',
      detail: error instanceof Error ? error.message : String(error),
    }, 500)
  }
}

/**
 * Accept only same-origin JSON mutations.
 * @param {Request} request - Incoming request.
 * @returns {boolean} Whether the request may reach a handler.
 */
function isSameOriginJson(request) {
  if (!(request.headers.get('content-type') ?? '').startsWith('application/json')) return false
  if (request.headers.get(HEADER) !== '1') return false
  const origin = request.headers.get('origin')
  if (origin === null) return true
  try {
    const source = new URL(origin)
    if (!['http:', 'https:'].includes(source.protocol) || source.origin !== origin) return false
    const host = request.headers.get('host') ?? new URL(request.url).host
    return new URL(`${source.protocol}//${host}`).host === source.host
  } catch {
    return false
  }
}

/**
 * Serialize a no-store JSON response.
 * @param {unknown} body - Payload.
 * @param {number} [status] - HTTP status.
 * @returns {Response} Response.
 */
function json(body, status = 200) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
}
