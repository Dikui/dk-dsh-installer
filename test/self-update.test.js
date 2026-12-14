import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { execFileSync } from 'node:child_process'
import { apply, ROUTE_BASE } from '../index.js'
import { authenticatedGithubFetch } from '../src/github-auth.js'
import { createOperations } from '../src/operations.js'

const repository = 'Dikui/dk-dsh-installer'
const commit = '1234567890abcdef1234567890abcdef12345678'
const name = 'dk-dsh-installer'
const runningVersion = JSON.parse(await readFile(new URL('../package.json', import.meta.url))).version
const refUrl = `https://api.github.com/repos/${repository}/git/ref/heads/main`
// The manifest is read through GitHub's contents API at the checked commit.
const manifestUrl = (sha) => `https://api.github.com/repos/${repository}/contents/package.json?ref=${sha}`
const treeUrl = (sha) => `https://api.github.com/repos/${repository}/git/trees/${sha}?recursive=1`
const blobUrl = (sha) => `https://api.github.com/repos/${repository}/git/blobs/${sha}`
const contents = (value) => ({ content: Buffer.from(JSON.stringify(value)).toString('base64'), encoding: 'base64' })
const ref = (sha) => ({ ref: 'refs/heads/main', object: { sha, type: 'commit' } })
const manifest = (version) => ({
  name,
  version,
  private: true,
  type: 'module',
  exports: { '.': './index.js', './client': './client.js', './package.json': './package.json' },
  files: ['index.js', 'client.js', 'src/*.js', 'cordis.patch.yml', 'docs', 'locale'],
  dsh: { bundle: { patch: './cordis.patch.yml' } },
})

function gitBlobSha(content) {
  return createHash('sha1').update(`blob ${Buffer.byteLength(content)}\0`).update(content).digest('hex')
}

/** One upstream Installer commit: manifest plus a tree of regular blobs. */
function installerCommit(version) {
  const files = new Map([
    ['package.json', JSON.stringify(manifest(version), null, 2)],
    ['index.js', `export const version = ${JSON.stringify(version)}\n`],
    ['client.js', 'export const client = true\n'],
    ['src/example.js', 'export const example = true\n'],
    ['cordis.patch.yml', ''],
    ['docs/GUIDE.md', '# guide\n'],
    ['locale/en.json', '{}\n'],
  ])
  const entries = []
  const blobs = new Map()
  for (const [path, content] of files) {
    const sha = gitBlobSha(content)
    entries.push({ path, mode: '100644', type: 'blob', sha, size: Buffer.byteLength(content) })
    blobs.set(sha, content)
  }
  return { manifest: manifest(version), entries, blobs }
}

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

async function fixture(t, {
  repos = [], settings = {}, tarball, failBlobsOnce = [], authenticate = false, treeError,
} = {}) {
  const profile = await tempProfile(t)
  const requests = []
  const headers = []
  const calls = []
  const upstream = { commit, manifest: manifest('90.0.0') }
  const treeBlobs = new Map()
  const failOnce = new Set(failBlobsOnce)
  // Fake GitHub's fixed endpoints and DSH's profile mutation service; no live requests or installs.
  const fetchInstaller = async (url, options) => {
    requests.push(url)
    headers.push(options.headers)
    if (tarball !== undefined && url === tarball.url) {
      assert.equal(options.redirect, 'follow')
      return new Response(await readFile(tarball.path))
    }
    assert.equal(options.redirect, 'error')
    assert.ok(options.signal instanceof AbortSignal)
    if (url === refUrl) return Response.json(ref(upstream.commit))
    if (url === `${refUrl.split('/git/ref')[0]}/compare/${'a'.repeat(40)}...${upstream.commit}?per_page=1&page=2`) {
      return Response.json({ status: upstream.relation, base_commit: { sha: 'a'.repeat(40) } })
    }
    if (url === manifestUrl(upstream.commit)) return Response.json(contents(upstream.manifest))
    if (url === treeUrl(upstream.commit)) {
      if (treeError !== undefined) throw treeError
      const data = installerCommit(upstream.manifest.version)
      for (const entry of data.entries) treeBlobs.set(entry.sha, data.blobs.get(entry.sha))
      return Response.json({ sha: upstream.commit, truncated: false, tree: data.entries })
    }
    const blob = /\/git\/blobs\/([a-f0-9]{40})$/.exec(url)
    if (blob !== null) {
      if (failOnce.delete(blob[1])) return Response.json({ message: 'temporary server failure' }, { status: 500 })
      const content = treeBlobs.get(blob[1])
      if (content === undefined) return Response.json({ message: 'Not Found' }, { status: 404 })
      return Response.json({
        sha: blob[1],
        size: Buffer.byteLength(content),
        encoding: 'base64',
        content: Buffer.from(content).toString('base64'),
      })
    }
    throw new Error(`Unexpected URL: ${url}`)
  }
  const manager = {
    application: 'restart-required',
    async installBundle(spec, options) {
      calls.push({ spec, options })
      return { changed: true, application: manager.application, version: options.expected.version }
    },
  }
  const ctx = { get: (service) => service === 'pluginManager' ? manager : undefined }
  const archiveRoot = join(profile, 'archive')
  const store = {
    path: join(profile, 'dk-dsh-installer', 'registry.json'),
    repos: () => repos,
    settings: () => ({ gitTimeoutMs: 5000, commandTimeoutMs: 60000, archiveRoot, ...settings }),
  }
  const token = 't'.repeat(40)
  const transport = authenticate
    ? authenticatedGithubFetch(fetchInstaller, { resolveToken: async () => ({ authenticated: true, token }) })
    : fetchInstaller
  const create = () => createOperations(ctx, store, { fetchInstaller: transport })
  return { operations: create(), requests, headers, calls, upstream, manager, create, profile, token }
}

function tarballManifest(tarball) {
  return JSON.parse(execFileSync('tar', ['-xOf', tarball, 'package/package.json'], { encoding: 'utf8' }))
}

// A check only offers the version; the independent action downloads that exact
// commit through api.github.com, verifies it, packs it locally and installs the file.
test('only an explicit Installer update installs the version checked at the official full commit', async (t) => {
  const { operations, requests, calls } = await fixture(t, { settings: { defaultBuildCommand: 'exit 1' } })
  const { installer } = await operations.checkInstaller()
  assert.deepEqual(installer, { version: runningVersion, status: 'update-available', candidate: { version: '90.0.0', commit } })
  assert.deepEqual(requests, [refUrl, manifestUrl(commit)])
  assert.deepEqual(calls, [])

  const result = await operations.updateInstaller(commit)
  assert.deepEqual(result.installer.lastUpdate, { status: 'restart-required', targetVersion: '90.0.0' })
  assert.equal(calls.length, 1)
  assert.match(calls[0].spec, /^file:.*\/dk-dsh-installer-90\.0\.0\.tgz$/)
  assert.deepEqual(calls[0].options, { expected: { name, version: '90.0.0' }, enabled: true })
  assert.deepEqual(tarballManifest(calls[0].spec.slice(5)), { ...manifest('90.0.0'), dshInstallerCommit: commit })
  assert.equal(requests[0], refUrl)
  assert.equal(requests[1], manifestUrl(commit))
  assert.equal(requests[2], treeUrl(commit), 'the install reads the tree of the checked commit')
  for (const url of requests) assert.equal(new URL(url).hostname, 'api.github.com')
  const bucketBlobs = new Set(installerCommit('90.0.0').entries.map((entry) => entry.sha))
  assert.deepEqual(
    new Set(requests.slice(3).map((url) => url.slice(blobUrl('').length))),
    bucketBlobs,
    'every verified blob of the checked commit is downloaded from the API',
  )
  assert.equal(requests.some((url) => /raw\.githubusercontent\.com|codeload\.github\.com/.test(url)), false)
  assert.equal(requests.some((url) => /^https:\/\/github\.com\//.test(url)), false, 'the install never touches github.com')
})

// The same optional token and quota mechanism used by tracking must cover the
// tree and blob requests of an Installer update.
test('the Installer API update reuses the configured GitHub token', async (t) => {
  const { operations, headers, token } = await fixture(t, { authenticate: true })
  await operations.checkInstaller()
  await operations.updateInstaller(commit)
  assert.ok(headers.length > 3)
  for (const value of headers) assert.equal(new Headers(value).get('authorization'), `Bearer ${token}`)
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
  const afterInstall = requests.length
  assert.ok(afterInstall > 2)
  assert.equal((await operations.checkInstaller()).installer.lastUpdate.status, 'restart-required')
  assert.deepEqual(requests.slice(afterInstall), [refUrl, manifestUrl(commit)])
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

// A failed download must leave the profile untouched, and a verified blob is
// never downloaded twice across the retry.
test('an interrupted download keeps the running Installer and reuses verified blobs', async (t) => {
  const failed = installerCommit('90.0.0').entries.find((entry) => entry.path === 'src/example.js').sha
  const { operations, requests, calls, profile } = await fixture(t, { failBlobsOnce: [failed] })
  await operations.checkInstaller()
  await assert.rejects(operations.updateInstaller(commit), (error) => {
    assert.equal(error.code, 'installer-source-failed')
    assert.match(error.detail, /HTTP 500/)
    return true
  })
  assert.deepEqual(calls, [], 'a failed download must not reach the plugin manager')
  assert.deepEqual(
    JSON.parse(await readFile(join(profile, 'package.json'), 'utf8')).dependencies,
    { [name]: 'file:installer.tgz' },
    'the installed Installer dependency is unchanged',
  )

  const recheck = await operations.checkInstaller()
  assert.deepEqual(recheck.installer.candidate, { commit, version: '90.0.0' })
  const retryStart = requests.length
  await operations.updateInstaller(commit)
  assert.deepEqual(
    requests.slice(retryStart).filter((url) => url.includes('/git/blobs/')),
    [blobUrl(failed)],
    'only the blob that failed is downloaded again',
  )
  assert.equal(calls.length, 1)
})

// Node puts the OpenSSL text in the fetch cause; the page must still recognise
// a certificate failure and refuse the update before touching the profile.
test('a certificate failure while downloading is reported and leaves the Installer intact', async (t) => {
  const treeError = new TypeError('fetch failed', {
    cause: Object.assign(new Error('unable to get local issuer certificate'), {
      code: 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
    }),
  })
  const { operations, calls } = await fixture(t, { treeError })
  await operations.checkInstaller()
  await assert.rejects(operations.updateInstaller(commit), { code: 'tls-certificate' })
  assert.deepEqual(calls, [])
})

// The page must distinguish an applied update from one that needs a restart.
test('the Installer reports the plugin manager applied state', async (t) => {
  const { operations, manager } = await fixture(t)
  manager.application = 'applied'
  await operations.checkInstaller()
  const { installer } = await operations.updateInstaller(commit)
  assert.deepEqual(installer.lastUpdate, { status: 'applied', targetVersion: '90.0.0' })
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
  assert.equal((await operations.checkInstaller()).installer.status, 'older')
  assert.deepEqual(calls, [])
})

test('same-version sync needs confirmation and records the checked SHA across reloads', async (t) => {
  const { operations, calls, profile, upstream, create } = await fixture(t)
  upstream.manifest.version = runningVersion
  assert.equal((await operations.checkInstaller()).installer.status, 'unknown')
  await assert.rejects(operations.updateInstaller(commit), { code: 'installer-check-required' })
  await operations.updateInstaller(commit, true)
  const packed = tarballManifest(calls[0].spec.slice(5))
  assert.equal(packed.dshInstallerCommit, commit)
  const dir = join(profile, 'node_modules', name)
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, 'package.json'), JSON.stringify(packed))
  const { installer } = await create().checkInstaller()
  assert.equal(installer.status, 'current')
  assert.equal(installer.saved.commit, commit)
  assert.equal(installer.candidate, undefined)
})

test('same-version updates require a fast-forward and unchanged saved SHA', async (t) => {
  const { operations, calls, profile, upstream } = await fixture(t)
  const dir = join(profile, 'node_modules', name)
  await mkdir(dir, { recursive: true })
  const save = (sha) => writeFile(join(dir, 'package.json'), JSON.stringify({ ...manifest(runningVersion), dshInstallerCommit: sha }))
  upstream.manifest.version = runningVersion
  await save('a'.repeat(40))
  for (const relation of ['behind', 'diverged', 'invalid']) {
    upstream.relation = relation
    const { installer } = await operations.checkInstaller()
    assert.equal(installer.status, relation === 'invalid' ? 'check-error' : relation)
    await assert.rejects(operations.updateInstaller(commit, true), { code: 'installer-check-required' })
  }
  upstream.relation = 'ahead'
  assert.equal((await operations.checkInstaller()).installer.status, 'new-commit')
  await save(commit)
  await assert.rejects(operations.updateInstaller(commit), { code: 'installer-check-required' })
  assert.equal(calls.length, 0)
  await save('a'.repeat(40))
  await operations.checkInstaller()
  await operations.updateInstaller(commit)
  assert.equal(calls.length, 1)
})

test('custom tarballs cannot sync by SHA', async (t) => {
  const { operations, upstream } = await fixture(t, { settings: { installerTarball: '/custom.tgz' } })
  upstream.manifest.version = runningVersion
  assert.equal((await operations.checkInstaller()).installer.status, 'custom-source')
  await assert.rejects(operations.updateInstaller(commit, true), { code: 'installer-check-required' })
})

test('the self check distinguishes unknown revisions and older versions and rejects malformed results', async (t) => {
  const { operations, requests, calls, upstream } = await fixture(t)
  for (const version of [runningVersion, `${runningVersion}+different-build`, '0.0.0']) {
    upstream.manifest.version = version
    assert.equal((await operations.checkInstaller()).installer.status, version === '0.0.0' ? 'older' : 'unknown', version)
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
