import { randomUUID } from 'node:crypto'
import { access, lstat, mkdir, readFile, readdir, realpath, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, isAbsolute, join, resolve } from 'node:path'
import {
  archiveDirectoryName,
  isInside,
  normalizeSettings,
  repoFlags,
  statusOf,
} from './model.js'
import {
  cloneDirectoryName,
  cloneRepo,
  expandHome,
  fetchRepo,
  git,
  gitInfo,
  packRepo,
  pullRepo,
  readJson,
  readTarballManifest,
  tarballContains,
} from './git.js'

const INSTALLER_PACKAGE = 'dk-dsh-installer'
const SKIP_DIRECTORIES = new Set(['node_modules', '.git', 'dist', 'build', 'coverage', '.cache', '.next', '.turbo', '.output'])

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

/** @returns {string} Current profile directory. */
export function profileDirectory() {
  const configured = process.env.DSH_PROFILE_DIR
  if (configured !== undefined && configured.trim().length > 0) return configured.trim()
  const home = process.env.DSH_HOME !== undefined && process.env.DSH_HOME.trim().length > 0
    ? process.env.DSH_HOME.trim()
    : join(homedir(), '.dsh')
  return join(home, 'profiles', process.env.DSH_PROFILE ?? 'desktop')
}

/** @returns {Promise<{ dir: string, manifest: any, path: string }>} Profile manifest. */
async function readProfile() {
  const dir = profileDirectory()
  const path = join(dir, 'package.json')
  const result = await readJson(path)
  if (!result.ok) throw new OperationError('profile-missing', `${path}: ${result.message ?? result.reason}`)
  if (result.value === null || typeof result.value !== 'object' || Array.isArray(result.value)) {
    throw new OperationError('profile-missing', `${path} is not a profile manifest`)
  }
  return { dir, manifest: result.value, path }
}

/** @param {any} manifest @param {string} name @returns {string | undefined} Saved dependency spec. */
function dependencySpec(manifest, name) {
  const dependencies = manifest?.dependencies
  if (dependencies === null || typeof dependencies !== 'object' || Array.isArray(dependencies)) return undefined
  const spec = dependencies[name]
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

/**
 * Validate that a directory is a local plugin bundle.
 * @param {string} repoPath - Repository root.
 * @returns {Promise<{ manifest: any, patchPath: string }>} Bundle facts.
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
  const patch = manifest?.dsh?.bundle?.patch
  if (name.length === 0 || version.length === 0) throw new OperationError('no-manifest', 'package name or version is missing')
  if (typeof patch !== 'string' || patch.trim().length === 0) throw new OperationError('not-bundle', `${name} has no dsh.bundle.patch`)
  const patchPath = resolve(repoPath, patch)
  if (!isInside(repoPath, patchPath)) throw new OperationError('not-bundle', `${name} points outside its own directory`)
  try {
    await access(patchPath)
  } catch {
    throw new OperationError('not-bundle', `${name} declares ${patch}, but the file does not exist`)
  }
  return { manifest, patchPath }
}

/** @param {number} timeout @returns {Promise<any>} Git availability. */
async function requireGit(timeout) {
  const result = await git(['--version'], { timeout })
  if (!result.ok) throw new OperationError('git-unavailable', result.stderr || result.message)
}

/** @param {any} repo @param {any} settings @param {boolean} installed @param {string | undefined} installedSpec @returns {Promise<any>} Enriched repository. */
async function derive(repo, settings, installed, installedSpec) {
  const info = await gitInfo(repo.path, settings.gitTimeoutMs)
  if (!info.ok) {
    const missing = info.reason === 'missing-path'
    return {
      ...repo,
      installed,
      installedSpec,
      installedVersion: repo.lastInstall?.version,
      packageVersion: undefined,
      status: statusOf({ missing, error: !missing }),
      error: missing ? undefined : info.reason,
      errorDetail: info.detail,
      flags: repoFlags({ missing, error: !missing, installed }),
    }
  }

  let packageVersion
  try {
    const bundle = await readBundle(repo.path)
    packageVersion = bundle.manifest.version
  } catch (error) {
    return {
      ...repo,
      ...info,
      installed,
      installedSpec,
      installedVersion: repo.lastInstall?.version,
      status: 'error',
      error: error instanceof OperationError ? error.code : 'no-manifest',
      errorDetail: error instanceof OperationError ? error.detail : String(error),
      flags: repoFlags({ error: true, installed }),
    }
  }

  const last = repo.lastInstall
  const sourceChanged = installed && last !== undefined
    && (last.commit !== info.commit || last.worktreeHash !== info.worktreeHash)
  const status = statusOf({
    installed,
    ahead: info.ahead,
    behind: info.behind,
    dirty: info.dirty,
    sourceChanged,
  })
  return {
    ...repo,
    ...info,
    installed,
    installedSpec,
    installedVersion: last?.version,
    packageVersion,
    sourceChanged,
    status,
    error: undefined,
    errorDetail: undefined,
    flags: repoFlags({ installed, ahead: info.ahead, behind: info.behind, dirty: info.dirty, sourceChanged }),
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
 * Read a registered repository without fetching.
 * @param {any} store - Registry store.
 * @param {any} repo - Registry entry.
 * @returns {Promise<any>} Enriched entry.
 */
async function inspect(store, repo) {
  const settings = store.settings()
  let profile
  try {
    profile = await readProfile()
  } catch (error) {
    throw error
  }
  const spec = dependencySpec(profile.manifest, repo.packageName)
  const installed = spec !== undefined
  return derive(repo, settings, installed, spec)
}

/**
 * Operations exposed to the page.
 * @param {{ logger?: { warn?: (message: string) => void } }} ctx - Host context.
 * @param {any} store - Registry store.
 * @returns {Record<string, any>} Operations.
 */
export function createOperations(ctx, store) {
  const busy = new Set()

  const settle = async (repo, extra = {}) => {
    const profile = await readProfile()
    return { repo, profile: { name: process.env.DSH_PROFILE ?? basename(profile.dir), dir: profile.dir }, ...extra }
  }

  return {
    registryPath: store.path,

    async list() {
      const profile = await readProfile()
      const repos = []
      for (const repo of store.repos()) {
        try {
          repos.push(await derive(
            repo,
            store.settings(),
            dependencySpec(profile.manifest, repo.packageName) !== undefined,
            dependencySpec(profile.manifest, repo.packageName),
          ))
        } catch (error) {
          repos.push({
            ...repo,
            status: 'error',
            error: error instanceof OperationError ? error.code : 'operation-error',
            errorDetail: error instanceof Error ? error.message : String(error),
          })
        }
      }
      return {
        profile: { name: process.env.DSH_PROFILE ?? basename(profile.dir), dir: profile.dir },
        registryPath: store.path,
        settings: store.settings(),
        repos,
      }
    },

    async checkAll() {
      await requireGit(store.settings().gitTimeoutMs)
      const repos = []
      for (const current of store.repos()) {
        let repo = current
        let fetchError
        try {
          const fetched = await fetchRepo(current.path, store.settings().gitTimeoutMs)
          if (!fetched.ok) fetchError = fetched.stderr || fetched.message || 'fetch-failed'
        } catch (error) {
          fetchError = error instanceof Error ? error.message : String(error)
        }
        try {
          repo = await inspect(store, current)
        } catch (error) {
          repo = {
            ...current,
            status: 'error',
            error: error instanceof OperationError ? error.code : 'operation-error',
            errorDetail: error instanceof Error ? error.message : String(error),
          }
        }
        if (fetchError !== undefined) {
          repo.fetchError = fetchError
          repo.status = repo.status === 'current' ? 'error' : repo.status
        }
        const lastCheck = {
          at: new Date().toISOString(),
          ...(fetchError === undefined ? {} : { error: fetchError }),
          hasUpdate: Number(repo.behind) > 0,
        }
        await store.update(current.id, { lastCheck })
        repos.push({ ...repo, lastCheck })
      }
      return { repos, settings: store.settings() }
    },

    async register(input) {
      const settings = store.settings()
      await requireGit(settings.gitTimeoutMs)
      const pathValue = typeof input.path === 'string' ? input.path.trim() : ''
      const urlValue = typeof input.url === 'string' ? input.url.trim() : ''
      if (pathValue.length === 0 && urlValue.length === 0) throw new OperationError('invalid-request', 'a path or git URL is required')

      let path
      let cloned = false
      if (pathValue.length > 0) {
        path = resolve(expandHome(pathValue))
      } else {
        const root = resolve(expandHome(settings.checkoutRoot))
        await mkdir(root, { recursive: true, mode: 0o700 })
        path = join(root, cloneDirectoryName(urlValue))
        try {
          const info = await stat(path)
          if (!info.isDirectory()) throw new OperationError('clone-failed', `${path} exists and is not a directory`)
        } catch (error) {
          if (error instanceof OperationError) throw error
          const clonedResult = await cloneRepo(urlValue, path, settings.commandTimeoutMs)
          if (!clonedResult.ok) throw new OperationError('clone-failed', clonedResult.stderr || clonedResult.message)
          cloned = true
        }
      }

      let real
      try {
        const info = await stat(path)
        if (!info.isDirectory()) throw new OperationError('not-directory', path)
        real = await realpath(path)
      } catch (error) {
        if (error instanceof OperationError) throw error
        throw new OperationError('missing-path', path)
      }

      const facts = await gitInfo(real, settings.gitTimeoutMs)
      if (!facts.ok) throw new OperationError(facts.reason, facts.detail)
      const bundle = await readBundle(real)
      const existing = store.repos().find((repo) => repo.packageName === bundle.manifest.name)
      if (existing !== undefined) throw new OperationError('duplicate', `${bundle.manifest.name} is already registered at ${existing.path}`)

      const repo = {
        id: randomUUID(),
        packageName: bundle.manifest.name,
        name: bundle.manifest.name,
        path: real,
        url: urlValue.length > 0 ? urlValue : (facts.remote.length > 0 ? facts.remote : undefined),
        branch: facts.branch === 'HEAD' ? undefined : facts.branch,
        buildCommand: typeof input.buildCommand === 'string' ? input.buildCommand.trim() : '',
        addedAt: new Date().toISOString(),
      }
      if (repo.url === undefined) delete repo.url
      if (repo.branch === undefined) delete repo.branch
      await store.add(repo)
      return settle(await inspect(store, repo), { cloned })
    },

    async remove(id) {
      if (typeof id !== 'string' || id.length === 0) throw new OperationError('invalid-request', 'id is required')
      if (!(await store.remove(id))) throw new OperationError('not-found', id)
      return { removed: id }
    },

    async settings(input) {
      if (input === null || typeof input !== 'object' || Array.isArray(input)) {
        throw new OperationError('invalid-settings', 'settings must be an object')
      }
      const normalized = normalizeSettings(input)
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
      const saved = await store.setSettings(normalized)
      return { settings: saved }
    },

    async install(id, options = {}) {
      if (typeof id !== 'string' || id.length === 0) throw new OperationError('invalid-request', 'id is required')
      if (busy.has(id)) throw new OperationError('busy', id)
      busy.add(id)
      try {
        const repo = store.find(id)
        if (repo === undefined) throw new OperationError('not-found', id)
        if (repo.packageName === INSTALLER_PACKAGE) throw new OperationError('operation-error', 'the installer cannot install itself')
        const settings = store.settings()
        await requireGit(settings.gitTimeoutMs)
        const before = await gitInfo(repo.path, settings.gitTimeoutMs)
        if (!before.ok) throw new OperationError(before.reason, before.detail)

        if (options.pull === true) {
          if (before.dirty) throw new OperationError('dirty-worktree', 'commit or stash the worktree before pulling')
          const pulled = await pullRepo(repo.path, settings.gitTimeoutMs * 3)
          if (!pulled.ok) throw new OperationError(pulled.timedOut ? 'timeout' : 'pull-failed', pulled.stderr || pulled.message)
        }

        const current = await gitInfo(repo.path, settings.gitTimeoutMs)
        if (!current.ok) throw new OperationError(current.reason, current.detail)
        if (current.dirty && options.allowDirty !== true) throw new OperationError('dirty-worktree', 'the checkout has uncommitted changes')

        const archiveRoot = resolve(expandHome(settings.archiveRoot))
        const directory = await uniqueArchiveDirectory(repo.packageName, archiveRoot)
        const packed = await packRepo(repo, settings, { archiveRoot, directoryName: basename(directory) })
        if (!packed.ok) throw new OperationError(packed.reason, packed.detail ?? packed.output)

        if (packed.manifest.name !== repo.packageName) {
          throw new OperationError('manifest-mismatch', `packed ${packed.manifest.name}, expected ${repo.packageName}`)
        }
        if (typeof packed.manifest.version !== 'string' || packed.manifest.version.length === 0) {
          throw new OperationError('manifest-mismatch', 'packed package has no version')
        }
        const patch = packed.manifest?.dsh?.bundle?.patch
        if (typeof patch !== 'string' || patch.trim().length === 0) {
          throw new OperationError('not-bundle', 'packed package has no dsh.bundle.patch')
        }
        const containsPatch = await tarballContains(packed.tarball, patch, settings.commandTimeoutMs)
        if (!containsPatch.ok || !containsPatch.contains) {
          throw new OperationError('not-bundle', `the tarball does not include ${patch}`)
        }

        const manager = ctx.get?.('pluginManager')
        if (manager === undefined || typeof manager.installBundle !== 'function') {
          throw new OperationError('no-plugin-manager', 'pluginManager service is not available')
        }

        let result
        try {
          result = await manager.installBundle(`file:${packed.tarball}`, {
            enabled: true,
            expected: { name: packed.manifest.name, version: packed.manifest.version },
          })
        } catch (error) {
          throw new OperationError('install-failed', error instanceof Error ? error.message : String(error))
        }
        if (result === undefined || result === null || result.application === 'failed' || result.application === 'cancelled' || result.error !== undefined) {
          const detail = result?.error?.detail
            ?? result?.error?.code
            ?? result?.packageResult?.output
            ?? result?.restartReason
            ?? 'the plugin manager rejected the installation'
          throw new OperationError('install-failed', String(detail).slice(-6000))
        }

        const profile = await readProfile()
        const savedSpec = dependencySpec(profile.manifest, repo.packageName)
        if (savedSpec === undefined) throw new OperationError('install-failed', 'the profile does not list the package after installation')
        if (!savedSpec.startsWith('file:') || dependencyPath(savedSpec, profile.dir) === undefined) {
          throw new OperationError('install-failed', `the profile saved ${savedSpec}, not a local tarball`)
        }

        const moduleDir = join(profile.dir, 'node_modules', repo.packageName)
        let moduleReal
        try {
          const moduleInfo = await lstat(moduleDir)
          moduleReal = await realpath(moduleDir)
          if (!moduleInfo.isDirectory() && !moduleInfo.isSymbolicLink()) {
            throw new OperationError('install-failed', `${moduleDir} is not a directory or symlink`)
          }
        } catch (error) {
          if (error instanceof OperationError) throw error
          throw new OperationError('install-failed', `installed package is missing at ${moduleDir}`)
        }
        if (isInside(repo.path, moduleReal)) {
          throw new OperationError('install-failed', `the installed package resolves into the source checkout: ${moduleReal}`)
        }
        const installed = await readJson(join(moduleDir, 'package.json'))
        if (!installed.ok || installed.value?.version !== packed.manifest.version) {
          throw new OperationError('install-failed', 'the installed package version does not match the tarball')
        }

        try {
          const lock = await readFile(join(profile.dir, 'pnpm-lock.yaml'), 'utf8')
          if (lock.includes(repo.path) && lock.includes('link:')) {
            throw new OperationError('install-failed', 'the lockfile still links the source checkout')
          }
        } catch (error) {
          if (error instanceof OperationError) throw error
          // A missing lockfile is not a failure; pnpm may not have written one yet.
        }

        const lastInstall = {
          at: new Date().toISOString(),
          version: packed.manifest.version,
          commit: current.commit,
          dirty: current.dirty,
          worktreeHash: current.worktreeHash,
          archive: packed.archiveDir,
          tarball: packed.tarball,
          application: result.application,
          restartReason: result.restartReason,
        }
        await store.update(id, { lastInstall, branch: current.branch === 'HEAD' ? repo.branch : current.branch })
        const enriched = await inspect(store, store.find(id))
        return settle(enriched, { result: installSummary(result), install: lastInstall })
      } finally {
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
        let result
        try {
          result = await manager.removeBundle(repo.packageName)
        } catch (error) {
          throw new OperationError('uninstall-failed', error instanceof Error ? error.message : String(error))
        }
        if (result === undefined || result === null || result.application === 'failed' || result.application === 'cancelled' || result.error !== undefined) {
          throw new OperationError('uninstall-failed', String(result?.error?.detail ?? result?.error?.code ?? 'the plugin manager rejected the removal'))
        }
        await store.update(id, { lastInstall: undefined })
        const profile = await readProfile()
        const stillInstalled = dependencySpec(profile.manifest, repo.packageName) !== undefined
        return { repo: await inspect(store, store.find(id)), result: installSummary(result), stillInstalled }
      } finally {
        busy.delete(id)
      }
    },

    async scan() {
      const settings = store.settings()
      const profile = await readProfile()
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
        suggestions.push({
          packageName,
          version: typeof manifest.version === 'string' ? manifest.version : undefined,
          spec,
          tarball: target?.endsWith('.tgz') ? target : undefined,
          checkout,
          url: checkout === undefined ? repositoryUrl(manifest) : undefined,
          found: checkout !== undefined,
        })
        if (suggestions.length >= 100) break
      }
      return { suggestions, scanned: Object.keys(dependencies).length }
    },
  }
}

/** @param {any} manifest @returns {string | undefined} Repository URL. */
function repositoryUrl(manifest) {
  const url = manifest?.repository?.url ?? manifest?.repository
  if (typeof url !== 'string') return undefined
  return url.replace(/^git\+/, '').replace(/\.git$/, '')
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
        const facts = await gitInfo(options.hint, options.timeout)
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
        const facts = await gitInfo(current.directory, options.timeout)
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
