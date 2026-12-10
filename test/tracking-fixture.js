import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { openStore } from '../src/store.js'
import { createOperations } from '../src/operations.js'

export const PACKAGE = 'dk-dsh-demo'
export const REPOSITORY = 'acme/dk-dsh-demo'
export const REF_URL = `https://api.github.com/repos/${REPOSITORY}/git/ref/heads/main`

export function gitBlobSha(content) {
  return createHash('sha1').update(`blob ${Buffer.byteLength(content)}\0`).update(content).digest('hex')
}

function shaFor(version, marker = '') {
  return createHash('sha1').update(`${PACKAGE}@${version}:${marker}`).digest('hex')
}

function quoted(value) {
  return `'${String(value).replace(/'/g, "''")}'`
}

export function lockText(name, tarball) {
  return `lockfileVersion: '9.0'\n\nimporters:\n\n  .:\n    dependencies:\n      ${quoted(name)}:\n        specifier: 'file:${tarball}'\n        version: 'file:${tarball}'\n`
}

export function tarballManifest(tarball) {
  return JSON.parse(execFileSync('tar', ['-xOf', tarball, 'package/package.json'], { encoding: 'utf8' }))
}

export function tarballText(tarball, path) {
  return execFileSync('tar', ['-xOf', tarball, path], { encoding: 'utf8' })
}

/** One upstream commit: manifest plus a tree of regular blobs. */
export function trackingCommit({ version, marker = '', extraFiles = {}, manifestPatch = {} } = {}) {
  const manifest = {
    name: PACKAGE,
    version,
    private: true,
    type: 'module',
    main: 'index.js',
    repository: 'https://github.com/acme/dk-dsh-demo',
    dsh: { bundle: { patch: './cordis.patch.yml' } },
    ...manifestPatch,
  }
  const files = new Map([
    ['package.json', JSON.stringify(manifest, null, 2)],
    ['index.js', `export const version = ${JSON.stringify(version)} // ${marker}\n`],
    ['cordis.patch.yml', `- insert:\n    - id: ${PACKAGE}\n      name: '${PACKAGE}'\n`],
    ...Object.entries(extraFiles),
  ])
  const entries = []
  const blobs = new Map()
  for (const [path, content] of files) {
    const sha = gitBlobSha(content)
    entries.push({ path, mode: '100644', type: 'blob', sha, size: Buffer.byteLength(content) })
    blobs.set(sha, content)
  }
  const currentSha = shaFor(version, marker)
  return { sha: currentSha, manifest, entries, blobs }
}

/**
 * A controllable api.github.com stand-in. It records every requested URL so a
 * test can prove which endpoints were used and which blobs were fetched twice.
 */
export function githubServer({ commit, rateLimit = false, failStatus = undefined, failBlobsOnce = [] } = {}) {
  const calls = []
  const headers = []
  let current = commit
  let inflightRateLimit = rateLimit
  let inflightFailure = failStatus
  const failOnce = new Set(failBlobsOnce)
  const fetch = async (url, init) => {
    calls.push(url)
    headers.push(init?.headers)
    if (inflightRateLimit) {
      return Response.json({ message: 'API rate limit exceeded for 1.2.3.4' }, {
        status: 403,
        headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1700000000' },
      })
    }
    if (inflightFailure !== undefined) return Response.json({ message: 'Not Found' }, { status: inflightFailure })
    if (url === REF_URL) {
      return Response.json({ ref: 'refs/heads/main', object: { type: 'commit', sha: current.sha } })
    }
    if (url.startsWith(`https://api.github.com/repos/${REPOSITORY}/contents/package.json?ref=${current.sha}`)) {
      return Response.json({
        type: 'file',
        encoding: 'base64',
        content: Buffer.from(JSON.stringify(current.manifest)).toString('base64'),
      })
    }
    if (url.startsWith(`https://api.github.com/repos/${REPOSITORY}/git/trees/${current.sha}`)) {
      return Response.json({ sha: current.sha, truncated: false, tree: current.entries })
    }
    const blob = /\/git\/blobs\/([a-f0-9]{40})$/.exec(url)
    if (blob !== null) {
      if (failOnce.delete(blob[1])) return Response.json({ message: 'temporary server failure' }, { status: 500 })
      const content = current.blobs.get(blob[1])
      if (content === undefined) return Response.json({ message: 'Not Found' }, { status: 404 })
      return Response.json({
        sha: blob[1],
        size: Buffer.byteLength(content),
        encoding: 'base64',
        content: Buffer.from(content).toString('base64'),
      })
    }
    throw new Error(`Unexpected GitHub request: ${url}`)
  }
  return {
    fetch,
    calls,
    headers,
    get currentSha() { return current.sha },
    setCommit(next) { current = next },
    setRateLimit(value) { inflightRateLimit = value },
    setFailure(status) { inflightFailure = status },
  }
}

/**
 * A profile that installed dk-dsh-demo directly from a local tgz, plus a
 * plugin-manager stand-in that writes the profile/lock/module state the real
 * manager writes on a tarball install.
 */
export async function trackingFixture(t, { version = '0.0.1', enabled = false, scripts = {} } = {}) {
  const base = await mkdtemp(join(tmpdir(), 'dki-tracking-'))
  const home = join(base, 'home')
  const profile = join(home, 'profiles', 'desktop')
  const source = join(base, 'source')
  const packs = join(base, 'packs')
  const archive = join(base, 'archive')
  const checkout = join(base, 'checkout')
  await mkdir(profile, { recursive: true })
  await mkdir(source, { recursive: true })
  await mkdir(packs, { recursive: true })
  await mkdir(archive, { recursive: true })
  await mkdir(checkout, { recursive: true })

  const manifest = {
    name: PACKAGE,
    version,
    private: true,
    type: 'module',
    main: 'index.js',
    repository: 'https://github.com/acme/dk-dsh-demo',
    dsh: { bundle: { patch: './cordis.patch.yml' } },
    ...(Object.keys(scripts).length === 0 ? {} : { scripts }),
  }
  await writeFile(join(source, 'package.json'), JSON.stringify(manifest, null, 2))
  await writeFile(join(source, 'index.js'), 'export const installed = true\n')
  await writeFile(join(source, 'cordis.patch.yml'), `- insert:\n    - id: ${PACKAGE}\n`)
  execFileSync('npm', ['pack', '--ignore-scripts', '--pack-destination', packs], { cwd: source, encoding: 'utf8' })
  const tarball = join(packs, `${PACKAGE}-${version}.tgz`)

  const profileManifest = {
    name: 'desktop',
    version: '0.0.0',
    dependencies: { [PACKAGE]: `file:${tarball}` },
    dsh: { profile: { bundles: enabled ? [PACKAGE] : [] } },
  }
  await writeFile(join(profile, 'package.json'), JSON.stringify(profileManifest, null, 2))
  await writeFile(join(profile, 'pnpm-lock.yaml'), lockText(PACKAGE, tarball))
  await mkdir(join(profile, 'node_modules', PACKAGE), { recursive: true })
  await writeFile(join(profile, 'node_modules', PACKAGE, 'package.json'), JSON.stringify(manifest, null, 2))

  const previousHome = process.env.DSH_HOME
  const previousProfile = process.env.DSH_PROFILE_DIR
  const previousName = process.env.DSH_PROFILE
  const previousMarker = process.env.DK_TRACKING_SCRIPT_MARKER
  process.env.DSH_HOME = home
  process.env.DSH_PROFILE_DIR = profile
  process.env.DSH_PROFILE = 'desktop'
  process.env.DK_TRACKING_SCRIPT_MARKER = join(base, 'script-ran')
  t.after(async () => {
    if (previousHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previousHome
    if (previousProfile === undefined) delete process.env.DSH_PROFILE_DIR
    else process.env.DSH_PROFILE_DIR = previousProfile
    if (previousName === undefined) delete process.env.DSH_PROFILE
    else process.env.DSH_PROFILE = previousName
    if (previousMarker === undefined) delete process.env.DK_TRACKING_SCRIPT_MARKER
    else process.env.DK_TRACKING_SCRIPT_MARKER = previousMarker
    await rm(base, { recursive: true, force: true })
  })

  const store = await openStore({})
  t.after(() => store.close())
  const calls = []
  const manager = {
    application: 'applied',
    rejectAfterSave: false,
    async installBundle(spec, options) {
      calls.push({ operation: 'install', spec, options })
      const installed = tarballManifest(spec.slice('file:'.length))
      const saved = JSON.parse(await readFile(join(profile, 'package.json'), 'utf8'))
      saved.dependencies[installed.name] = spec
      const bundles = new Set(saved.dsh?.profile?.bundles ?? [])
      if (options.enabled === true) bundles.add(installed.name)
      else bundles.delete(installed.name)
      saved.dsh = { ...(saved.dsh ?? {}), profile: { ...(saved.dsh?.profile ?? {}), bundles: [...bundles] } }
      await writeFile(join(profile, 'package.json'), JSON.stringify(saved, null, 2))
      await writeFile(join(profile, 'pnpm-lock.yaml'), lockText(installed.name, spec.slice('file:'.length)))
      await mkdir(join(profile, 'node_modules', installed.name), { recursive: true })
      await writeFile(join(profile, 'node_modules', installed.name, 'package.json'), JSON.stringify(installed, null, 2))
      if (this.rejectAfterSave) {
        return { changed: true, application: 'failed', error: { detail: 'the plugin could not be enabled' } }
      }
      return {
        changed: true,
        application: this.application,
        bundle: installed.name,
        version: installed.version,
        warnings: [],
      }
    },
    async removeBundle(name) {
      calls.push({ operation: 'remove', name })
      return { changed: true, application: 'applied', bundle: name, warnings: [] }
    },
  }
  const operations = createOperations({ get: (name) => (name === 'pluginManager' ? manager : undefined) }, store)
  await operations.settings({
    archiveRoot: archive,
    checkoutRoot: checkout,
    scanRoots: [base],
    gitTimeoutMs: 20000,
    commandTimeoutMs: 60000,
    autoCheckMinutes: 0,
  })
  return { base, home, profile, source, archive, store, manager, calls, tarball, operations }
}

export async function register(fixture, operations = fixture.operations) {
  return operations.trackingRegister({ packageName: PACKAGE, repository: REPOSITORY, branch: 'main' })
}

export function itemOf(snapshot) {
  return snapshot.items.find((item) => item.packageName === PACKAGE)
}

export function serverOperations(fixture, server) {
  return createOperations(
    { get: (name) => (name === 'pluginManager' ? fixture.manager : undefined) },
    fixture.store,
    { fetchGitHub: server.fetch, fetchInstaller: async () => new Response(null, { status: 503 }) },
  )
}

export function profileDir(fixture) {
  return resolve(fixture.profile)
}
