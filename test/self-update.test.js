import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { execFileSync } from 'node:child_process'
import { apply, ROUTE_BASE } from '../index.js'
import { createOperations } from '../src/operations.js'

const commit = '1234567890abcdef1234567890abcdef12345678'
const name = 'dk-dsh-installer'
const runningVersion = JSON.parse(await readFile(new URL('../package.json', import.meta.url))).version
const refUrl = 'https://api.github.com/repos/Dikui/dk-dsh-installer/git/ref/heads/main'
// The manifest is read through GitHub's contents API at the checked commit.
const manifestUrl = (sha) => `https://api.github.com/repos/Dikui/dk-dsh-installer/contents/package.json?ref=${sha}`
const contents = (value) => ({ content: Buffer.from(JSON.stringify(value)).toString('base64'), encoding: 'base64' })
const ref = (sha) => ({ ref: 'refs/heads/main', object: { sha, type: 'commit' } })
const manifest = (version) => ({ name, version, dsh: { bundle: { patch: './cordis.patch.yml' } } })

async function tempProfile(t) {
  const dir = await mkdtemp(join(tmpdir(), 'dki-self-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  t.mock.property(process, 'env', { ...process.env, DSH_HOME: dir, DSH_PROFILE_DIR: dir })
  await writeFile(join(dir, 'package.json'), JSON.stringify({ name: 'desktop', dependencies: { [name]: 'file:installer.tgz' } }))
  return dir
}

// Build a real npm-compatible tarball so the installer validates its manifest.
async function installerTarball(t, version = '90.0.0') {
  const root = await mkdtemp(join(tmpdir(), 'dki-installer-tgz-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  await mkdir(join(root, 'package'), { recursive: true })
  await writeFile(join(root, 'package', 'package.json'), JSON.stringify(manifest(version), null, 2))
  await writeFile(join(root, 'package', 'cordis.patch.yml'), '')
  const path = join(root, `${name}-${version}.tgz`)
  execFileSync('tar', ['-czf', path, '-C', root, 'package'])
  return path
}

async function fixture(t, { repos = [], settings = {}, tarball } = {}) {
  const profile = await tempProfile(t)
  const requests = []
  const calls = []
  const upstream = { commit, manifest: manifest('90.0.0') }
  // Fake GitHub's fixed endpoints and DSH's profile mutation service; no live requests or installs.
  const fetchInstaller = async (url, options) => {
    requests.push(url)
    if (tarball !== undefined && url === tarball.url) {
      assert.equal(options.redirect, 'follow')
      return new Response(await readFile(tarball.path))
    }
    assert.equal(options.redirect, 'error')
    assert.ok(options.signal instanceof AbortSignal)
    if (url === refUrl) return Response.json(ref(upstream.commit))
    if (url === manifestUrl(upstream.commit)) return Response.json(contents(upstream.manifest))
    throw new Error(`Unexpected URL: ${url}`)
  }
  const manager = {
    async installBundle(spec, options) {
      calls.push({ spec, options })
      return { changed: true, application: 'restart-required', version: options.expected.version }
    },
  }
  const ctx = { get: (service) => service === 'pluginManager' ? manager : undefined }
  const archiveRoot = join(profile, 'archive')
  const store = {
    repos: () => repos,
    settings: () => ({ gitTimeoutMs: 5000, commandTimeoutMs: 60000, archiveRoot, ...settings }),
  }
  const create = () => createOperations(ctx, store, { fetchInstaller })
  return { operations: create(), requests, calls, upstream, manager, create, profile }
}

// Small spec: a check only offers the pinned version; only the independent action installs it.
test('only an explicit Installer update installs the version checked at the official full commit', async (t) => {
  const { operations, requests, calls } = await fixture(t)
  const { installer } = await operations.checkInstaller()
  assert.deepEqual(installer, { version: runningVersion, status: 'update-available', candidate: { version: '90.0.0', commit } })
  assert.deepEqual(requests, [refUrl, manifestUrl(commit)])
  assert.deepEqual(calls, [])

  const result = await operations.updateInstaller(commit)
  assert.deepEqual(result.installer.lastUpdate, { status: 'restart-required', targetVersion: '90.0.0' })
  assert.deepEqual(calls, [{
    spec: `github:Dikui/dk-dsh-installer#${commit}`,
    options: { expected: { name, version: '90.0.0' }, enabled: true },
  }])
  assert.deepEqual(requests, [refUrl, manifestUrl(commit)], 'a click never looks up a different tip')
})

// Small spec: a configured tarball URL replaces the GitHub clone as the install source.
test('the Installer can install from a configured tarball URL', async (t) => {
  const path = await installerTarball(t)
  const { operations, requests, calls } = await fixture(t, {
    settings: { installerTarball: 'https://mirror.example.com/dk-dsh-installer-90.0.0.tgz' },
    tarball: { path, url: 'https://mirror.example.com/dk-dsh-installer-90.0.0.tgz' },
  })
  await operations.checkInstaller()
  await operations.updateInstaller(commit)
  assert.deepEqual(requests, [refUrl, manifestUrl(commit), 'https://mirror.example.com/dk-dsh-installer-90.0.0.tgz'])
  assert.match(calls[0].spec, /^file:.*dk-dsh-installer-90\.0\.0\.tgz$/)
  assert.deepEqual(calls[0].options.expected, { name, version: '90.0.0' })
})

// Small spec: a local .tgz is validated in place and handed to the plugin manager.
test('the Installer can install from a local tarball without git metadata', async (t) => {
  const path = await installerTarball(t)
  const { operations, requests, calls } = await fixture(t, { settings: { installerTarball: path } })
  await operations.checkInstaller()
  await operations.updateInstaller(commit)
  assert.equal(calls[0].spec, `file:${path}`)
  assert.deepEqual(calls[0].options.expected, { name, version: '90.0.0' })
  assert.deepEqual(requests, [refUrl, manifestUrl(commit)], 'the local source needs no extra network request')
})

// Small spec: a source tarball that does not match the checked version is refused.
test('a tarball whose manifest does not match the checked version is refused', async (t) => {
  const path = await installerTarball(t, '89.0.0')
  const { operations, calls } = await fixture(t, { settings: { installerTarball: path } })
  await operations.checkInstaller()
  await assert.rejects(operations.updateInstaller(commit), { code: 'manifest-mismatch' })
  assert.deepEqual(calls, [])
})

// Small spec: a successful staged install does not stop checks or reoffer its version.
test('checking again after a staged install preserves restart status but still checks upstream', async (t) => {
  const { operations, requests, calls, upstream } = await fixture(t)
  await operations.checkInstaller()
  await operations.updateInstaller(commit)
  assert.equal((await operations.checkInstaller()).installer.lastUpdate.status, 'restart-required')
  assert.deepEqual(requests, [refUrl, manifestUrl(commit), refUrl, manifestUrl(commit)])
  upstream.commit = 'malformed'
  const afterFailure = (await operations.checkInstaller()).installer
  assert.equal(afterFailure.status, 'check-error')
  assert.equal(afterFailure.lastUpdate.status, 'restart-required')
  await assert.rejects(operations.updateInstaller(commit), { code: 'installer-check-required' })
  assert.equal(calls.length, 1)
  upstream.commit = '2'.repeat(40)
  upstream.manifest.version = '91.0.0'
  assert.deepEqual((await operations.checkInstaller()).installer.candidate, { commit: upstream.commit, version: '91.0.0' })
})

// Small spec: an old panel's update can outlive a Host reload; later requests wait and then run.
test('a pending self-update queues repeated requests and checks across a Host recreation', async (t) => {
  const { operations, manager, create } = await fixture(t)
  const entered = Promise.withResolvers()
  const release = Promise.withResolvers()
  manager.installBundle = async () => {
    entered.resolve()
    await release.promise
    return { application: 'applied' }
  }
  await operations.checkInstaller()
  const update = operations.updateInstaller(commit)
  await Promise.race([entered.promise, update])
  const reloaded = create()
  const settled = []
  const track = (name, promise) => {
    promise.then((value) => settled.push([name, 'ok', value]), (error) => settled.push([name, 'error', error]))
    return promise
  }
  const repeat = track('repeat', operations.updateInstaller(commit))
  const check = track('check', reloaded.checkAll())
  const checkInstaller = track('check-installer', reloaded.checkInstaller())
  const updateAll = track('update-all', reloaded.updateAll())
  await new Promise((resolve) => setTimeout(resolve, 50))
  assert.deepEqual(settled, [], 'queued requests wait for the pending update')
  release.resolve()
  await update
  await assert.rejects(repeat, { code: 'installer-check-required' })
  assert.deepEqual((await check).repos, [])
  assert.equal((await checkInstaller).installer.status, 'update-available')
  assert.equal((await updateAll).current, 0)
  await assert.rejects(create().updateInstaller(commit), { code: 'installer-check-required' })
})

// Small spec: candidates are invalidated by a completed check and checked against saved state on click.
test('an outdated click cannot install a stale commit or replace the same or a newer saved Installer', async (t) => {
  const { operations, profile, upstream, calls } = await fixture(t)
  await operations.checkInstaller()
  upstream.commit = '2'.repeat(40)
  await operations.checkInstaller()
  await assert.rejects(operations.updateInstaller(commit), { code: 'installer-check-required' })
  const dir = join(profile, 'node_modules', name)
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, 'package.json'), JSON.stringify(manifest('91.0.0')))
  await assert.rejects(operations.updateInstaller(upstream.commit), { code: 'installer-check-required' })
  assert.equal((await operations.checkInstaller()).installer.status, 'current')
  assert.deepEqual(calls, [])
})

// Small spec: only valid strictly newer manifests produce an install candidate.
test('the self check suppresses equal and older versions and rejects malformed official results', async (t) => {
  const { operations, requests, calls, upstream } = await fixture(t)
  for (const version of [runningVersion, `${runningVersion}+different-build`, '0.0.0']) {
    upstream.manifest.version = version
    assert.equal((await operations.checkInstaller()).installer.status, 'current', version)
  }
  upstream.manifest.version = '90.0.0-01'
  assert.equal((await operations.checkInstaller()).installer.status, 'check-error')
  upstream.manifest = { ...manifest('90.0.0'), name: 'unrelated' }
  assert.equal((await operations.checkInstaller()).installer.status, 'check-error')
  upstream.manifest = { name, version: '90.0.0' }
  assert.equal((await operations.checkInstaller()).installer.status, 'check-error')
  upstream.commit = 'main'
  await operations.checkInstaller()
  assert.equal(requests.at(-1), refUrl)
  await assert.rejects(operations.updateInstaller(commit), { code: 'installer-check-required' })
  assert.deepEqual(calls, [])
})

// Small spec: ordinary repository checks never touch Installer, including a legacy registration.
test('checking registered repositories does not check the Installer', async (t) => {
  const entry = { id: 'legacy-installer', packageName: name }
  const { operations, requests } = await fixture(t, { repos: [entry] })
  const before = (await operations.list()).installer
  assert.deepEqual((await operations.checkAll()).repos, [])
  assert.deepEqual(requests, [])
  assert.deepEqual((await operations.list()).installer, before)
  assert.equal((await operations.checkInstaller()).installer.status, 'update-available')
})

// Small spec: batch update must neither install Installer nor change its check state or use its transport.
test('Update all ignores the Installer even when it is registered and checked', async (t) => {
  const { operations, requests, calls } = await fixture(t, { repos: [{ packageName: name }] })
  const checkBefore = (await operations.list()).installer
  assert.deepEqual(await operations.updateAll(), { updated: [], failed: [], skipped: [], current: 0 })
  assert.deepEqual((await operations.list()).installer, checkBefore)
  assert.deepEqual(requests, [])
  assert.deepEqual(calls, [])
})

// Small spec: a saved package whose activation fails is not reported as applied or reoffered.
test('the Installer retains a saved-but-not-enabled result after another check', async (t) => {
  const { operations, manager } = await fixture(t)
  manager.installBundle = async () => ({
    stage: 'enable', version: '90.0.0', application: 'failed', error: { diagnostic: 'enable failed' },
  })
  await operations.checkInstaller()
  await assert.rejects(operations.updateInstaller(commit), { code: 'install-failed', detail: 'enable failed' })
  const { installer } = await operations.checkInstaller()
  assert.equal(installer.candidate, undefined)
  assert.equal(installer.lastUpdate.status, 'enable-failed')
})

// Small spec: checking through the Host requires the same-origin JSON envelope and never installs.
test('the dedicated Installer check route reports the official candidate', async (t) => {
  await tempProfile(t)
  const routes = new Map()
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url) => {
    if (url === refUrl) return Response.json(ref(commit))
    assert.equal(url, manifestUrl(commit))
    return Response.json(contents(manifest('90.0.0')))
  })
  apply({
    effect: (fn) => fn(),
    connection: { fetch: { register: (route) => routes.set(route.path, route) } },
    get: () => ({ installBundle: (...args) => calls.push(args) }),
  })
  const path = `${ROUTE_BASE}/check-installer`
  const url = `http://localhost:44556${path}`
  const headers = { 'content-type': 'application/json', 'x-dk-dsh-installer': '1', origin: new URL(url).origin }
  const request = (origin) => new Request(url, { method: 'POST', headers: { ...headers, origin }, body: '{}' })
  const fetchRoute = routes.get(path).fetch
  const forbidden = await fetchRoute(request('https://other.example'))
  assert.equal(forbidden.status, 403)
  const response = await fetchRoute(request(headers.origin))
  assert.equal(response.status, 200)
  assert.deepEqual((await response.json()).installer.candidate, { commit, version: '90.0.0' })
  assert.deepEqual(calls, [])
})

// Small spec: the update action has the same origin and JSON guards as other Host mutations.
test('the Installer update route rejects unauthorized or invalid requests before installation', async (t) => {
  const calls = []
  const routes = new Map()
  await tempProfile(t)
  // Mock the Host's route registrar; no server is started.
  apply({
    effect: (fn) => fn(),
    connection: { fetch: { register: (route) => routes.set(route.path, route) } },
    get: () => ({ installBundle: (...args) => calls.push(args) }),
  })
  const url = `http://localhost:44556${ROUTE_BASE}/update-installer`
  const fetchRoute = routes.get(`${ROUTE_BASE}/update-installer`)?.fetch
  assert.equal(typeof fetchRoute, 'function')
  const headers = { 'content-type': 'application/json', 'x-dk-dsh-installer': '1', origin: new URL(url).origin }
  for (const [request, status, reason] of [
    [new Request(url), 405, 'method-not-allowed'],
    [new Request(url, { method: 'POST', headers: { ...headers, origin: 'https://other.example' }, body: '{}' }), 403, 'forbidden'],
    [new Request(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }), 403, 'forbidden'],
    [new Request(url, { method: 'POST', headers, body: '{' }), 400, 'invalid-request'],
    [new Request(url, { method: 'POST', headers, body: '{"commit":"main"}' }), 400, 'invalid-request'],
    [new Request(url, { method: 'POST', headers, body: JSON.stringify({ commit }) }), 400, 'installer-check-required'],
  ]) {
    const response = await fetchRoute(request)
    assert.equal(response.status, status)
    assert.equal((await response.json()).reason, reason)
  }
  assert.deepEqual(calls, [])
})
