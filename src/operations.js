import { randomUUID } from 'node:crypto'
import { access, lstat, mkdir, readFile, readdir, realpath, rm, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, isAbsolute, join, normalize, resolve, sep } from 'node:path'
import {
  archiveDirectoryName,
  isInside,
  normalizeSettings,
  repoFlags,
  statusOf,
} from './model.js'
import {
  cachePath,
  checkoutInfo,
  checkoutRemote,
  cloneDirectoryName,
  cloneRepo,
  expandHome,
  fetchBranch,
  git,
  packRepo,
  readJson,
  readTarballManifest,
  sameRemote,
  listTarballEntries,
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

/** @param {any} manifest @returns {string[]} Package-relative patch files in declaration order. */
function bundlePatchFiles(manifest) {
  const value = manifest.dsh?.bundle?.patch
  const files = Array.isArray(value) ? value : [value]
  if (!files.length || files.some((file) => typeof file !== 'string' || !file.trim())) {
    throw new OperationError('not-bundle', `${manifest.name}: dsh.bundle.patch must be a file path or a non-empty list of file paths`)
  }
  return files.map((file) => {
    const path = normalize(file)
    if (isAbsolute(path) || path === '..' || path.startsWith(`..${sep}`)) {
      throw new OperationError('not-bundle', `${manifest.name}: ${file} must be relative to the package directory`)
    }
    return path
  })
}

/**
 * Validate that a directory is a local plugin bundle.
 * @param {string} repoPath - Repository root.
 * @returns {Promise<{ manifest: any }>} Bundle facts.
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
  if (name.length === 0 || version.length === 0) throw new OperationError('no-manifest', 'package name or version is missing')
  const root = await realpath(repoPath)
  for (const patch of bundlePatchFiles(manifest)) {
    const path = await realpath(join(root, patch)).catch(() => undefined)
    if (path === undefined) throw new OperationError('not-bundle', `${name} declares ${patch}, but the file is missing or inaccessible`)
    if (!isInside(root, path)) throw new OperationError('not-bundle', `${name}: ${patch} points outside its own directory`)
    if (!(await stat(path)).isFile()) throw new OperationError('not-bundle', `${name}: ${patch} is not a file`)
  }
  return { manifest }
}

/** @param {number} timeout @returns {Promise<any>} Git availability. */
async function requireGit(timeout) {
  const result = await git(['--version'], { timeout })
  if (!result.ok) throw new OperationError('git-unavailable', result.stderr || result.message)
}

/**
 * Facts about the managed clone and the installed package behind one entry.
 * @param {any} repo - Registry entry.
 * @param {any} settings - Installer settings.
 * @param {boolean} installed - Whether the profile lists the package.
 * @param {string | undefined} installedSpec - Saved dependency spec.
 * @returns {Promise<any>} Enriched repository.
 */
async function derive(repo, settings, installed, installedSpec) {
  const dir = cachePath(repo.url ?? '', settings.checkoutRoot)
  const base = {
    ...repo,
    dir,
    installed,
    installedSpec,
    installedVersion: repo.lastInstall?.version,
  }
  if (repo.url === undefined) {
    return {
      ...base,
      status: 'error',
      error: 'no-remote-url',
      errorDetail: 'the entry has no git URL; remove it and register the remote again',
      flags: repoFlags({ installed, error: true }),
    }
  }

  const branch = repo.branch ?? 'main'
  const info = await checkoutInfo(dir, settings.gitTimeoutMs, branch)
  if (!info.ok) {
    const missing = info.reason === 'missing-path'
    return {
      ...base,
      status: statusOf({ installed, missing, error: !missing }),
      error: missing ? undefined : info.reason,
      errorDetail: missing ? undefined : info.detail,
      flags: repoFlags({ installed, missing, error: !missing }),
    }
  }

  if (!sameRemote(info.remote, repo.url)) {
    return {
      ...base,
      ...info,
      branch,
      status: 'error',
      error: 'clone-mismatch',
      errorDetail: `the clone tracks ${info.remote || 'no remote'}, expected ${repo.url}`,
      flags: repoFlags({ installed, error: true }),
    }
  }

  let packageVersion
  try {
    packageVersion = (await readBundle(dir)).manifest.version
  } catch (error) {
    return {
      ...base,
      ...info,
      branch,
      status: 'error',
      error: error instanceof OperationError ? error.code : 'no-manifest',
      errorDetail: error instanceof OperationError ? error.detail : String(error),
      flags: repoFlags({ installed, error: true }),
    }
  }

  const commit = info.remoteCommit ?? info.commit
  const last = repo.lastInstall
  const updateAvailable = installed === true
    && (last === undefined || last.commit === undefined || last.commit !== commit)
  return {
    ...base,
    ...info,
    branch,
    commit,
    packageVersion,
    updateAvailable,
    status: statusOf({ installed, updateAvailable }),
    error: undefined,
    errorDetail: undefined,
    flags: repoFlags({ installed, updateAvailable }),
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
          const fetched = current.url === undefined
            ? { ok: false, stderr: 'the entry has no git URL' }
            : await fetchBranch(
              cachePath(current.url, store.settings().checkoutRoot),
              current.branch ?? 'main',
              store.settings().gitTimeoutMs * 3,
            )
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
          hasUpdate: repo.updateAvailable === true,
        }
        await store.update(current.id, { lastCheck })
        repos.push({ ...repo, lastCheck })
      }
      return { repos, settings: store.settings() }
    },

    async register(input) {
      const settings = store.settings()
      await requireGit(settings.gitTimeoutMs)
      const urlValue = typeof input.url === 'string' ? input.url.trim() : ''
      if (urlValue.length === 0) {
        throw new OperationError('invalid-request', 'a git URL is required; local checkouts are no longer registered')
      }
      const branch = typeof input.branch === 'string' && input.branch.trim().length > 0 ? input.branch.trim() : 'main'
      if (!/^[A-Za-z0-9._/-]+$/.test(branch)) {
        throw new OperationError('invalid-request', 'the branch name contains unsupported characters')
      }

      const root = resolve(expandHome(settings.checkoutRoot))
      await mkdir(root, { recursive: true, mode: 0o700 })
      const dir = cachePath(urlValue, settings.checkoutRoot)
      let cloned = false
      const existing = await checkoutInfo(dir, settings.gitTimeoutMs)
      if (existing.ok) {
        if (!sameRemote(existing.remote, urlValue)) {
          throw new OperationError('clone-failed', `${dir} already tracks ${existing.remote || 'another remote'}`)
        }
      } else if (existing.reason === 'missing-path') {
        const clonedResult = await cloneRepo(urlValue, dir, settings.commandTimeoutMs)
        if (!clonedResult.ok) {
          await rm(dir, { recursive: true, force: true })
          throw new OperationError(clonedResult.timedOut ? 'timeout' : 'clone-failed', clonedResult.stderr || clonedResult.message)
        }
        cloned = true
      } else {
        throw new OperationError(existing.reason, existing.detail)
      }

      const fetched = await fetchBranch(dir, branch, settings.gitTimeoutMs * 3)
      if (!fetched.ok) throw new OperationError(fetched.timedOut ? 'timeout' : 'fetch-failed', fetched.stderr || fetched.message)
      const moved = await checkoutRemote(dir, branch, settings.gitTimeoutMs)
      if (!moved.ok) throw new OperationError(moved.timedOut ? 'timeout' : 'branch-missing', moved.stderr || moved.message)

      const bundle = await readBundle(dir)
      const duplicate = store.repos().find((repo) => repo.packageName === bundle.manifest.name)
      if (duplicate !== undefined) {
        throw new OperationError('duplicate', `${bundle.manifest.name} is already registered (${duplicate.url ?? duplicate.id})`)
      }

      const repo = {
        id: randomUUID(),
        packageName: bundle.manifest.name,
        name: bundle.manifest.name,
        url: urlValue,
        branch,
        buildCommand: typeof input.buildCommand === 'string' ? input.buildCommand.trim() : '',
        addedAt: new Date().toISOString(),
      }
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

    async install(id) {
      if (typeof id !== 'string' || id.length === 0) throw new OperationError('invalid-request', 'id is required')
      if (busy.has(id)) throw new OperationError('busy', id)
      busy.add(id)
      try {
        const repo = store.find(id)
        if (repo === undefined) throw new OperationError('not-found', id)
        if (repo.packageName === INSTALLER_PACKAGE) throw new OperationError('operation-error', 'the installer cannot install itself')
        const settings = store.settings()
        await requireGit(settings.gitTimeoutMs)
        if (repo.url === undefined) throw new OperationError('no-remote-url', 'the entry has no git URL')
        const branch = repo.branch ?? 'main'
        const dir = cachePath(repo.url, settings.checkoutRoot)

        let info = await checkoutInfo(dir, settings.gitTimeoutMs)
        if (!info.ok && info.reason === 'missing-path') {
          const cloned = await cloneRepo(repo.url, dir, settings.commandTimeoutMs)
          if (!cloned.ok) {
            await rm(dir, { recursive: true, force: true })
            throw new OperationError(cloned.timedOut ? 'timeout' : 'clone-failed', cloned.stderr || cloned.message)
          }
          info = await checkoutInfo(dir, settings.gitTimeoutMs)
        }
        if (!info.ok) throw new OperationError(info.reason, info.detail)
        if (!sameRemote(info.remote, repo.url)) {
          throw new OperationError('clone-mismatch', `the clone tracks ${info.remote || 'no remote'}, expected ${repo.url}`)
        }

        const fetched = await fetchBranch(dir, branch, settings.gitTimeoutMs * 3)
        if (!fetched.ok) throw new OperationError(fetched.timedOut ? 'timeout' : 'fetch-failed', fetched.stderr || fetched.message)
        const moved = await checkoutRemote(dir, branch, settings.gitTimeoutMs)
        if (!moved.ok) throw new OperationError(moved.timedOut ? 'timeout' : 'branch-missing', moved.stderr || moved.message)
        const current = await checkoutInfo(dir, settings.gitTimeoutMs, branch)
        if (!current.ok) throw new OperationError(current.reason, current.detail)

        const archiveRoot = resolve(expandHome(settings.archiveRoot))
        const directory = await uniqueArchiveDirectory(repo.packageName, archiveRoot)
        const packed = await packRepo({ dir, buildCommand: repo.buildCommand }, settings, { archiveRoot, directoryName: basename(directory) })
        if (!packed.ok) throw new OperationError(packed.reason, packed.detail ?? packed.output)

        if (packed.manifest.name !== repo.packageName) {
          throw new OperationError('manifest-mismatch', `packed ${packed.manifest.name}, expected ${repo.packageName}`)
        }
        if (typeof packed.manifest.version !== 'string' || packed.manifest.version.length === 0) {
          throw new OperationError('manifest-mismatch', 'packed package has no version')
        }
        const patches = bundlePatchFiles(packed.manifest)
        const listing = await listTarballEntries(packed.tarball, settings.commandTimeoutMs)
        if (!listing.ok) throw new OperationError(listing.reason, listing.detail)
        for (const patch of patches) {
          if (!listing.entries.has(`package/${patch.split(sep).join('/')}`)) {
            throw new OperationError('not-bundle', `the tarball does not include ${patch}`)
          }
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
        if (isInside(dir, moduleReal)) {
          throw new OperationError('install-failed', `the installed package resolves into the source checkout: ${moduleReal}`)
        }
        const installed = await readJson(join(moduleDir, 'package.json'))
        if (!installed.ok || installed.value?.version !== packed.manifest.version) {
          throw new OperationError('install-failed', 'the installed package version does not match the tarball')
        }

        try {
          const lock = await readFile(join(profile.dir, 'pnpm-lock.yaml'), 'utf8')
          if (lock.includes(dir) && lock.includes('link:')) {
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
          archive: packed.archiveDir,
          tarball: packed.tarball,
          application: result.application,
          restartReason: result.restartReason,
        }
        await store.update(id, { lastInstall })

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
        const origin = checkout === undefined ? undefined : (await checkoutInfo(checkout, settings.gitTimeoutMs)).remote
        const url = scanRegistrationUrl(origin || manifest?.repository?.url || manifest?.repository)
        suggestions.push({
          packageName,
          version: typeof manifest.version === 'string' ? manifest.version : undefined,
          spec,
          tarball: target?.endsWith('.tgz') ? target : undefined,
          checkout,
          url,
          found: url !== undefined,
        })
        if (suggestions.length >= 100) break
      }
      return { suggestions, scanned: Object.keys(dependencies).length }
    },
  }
}

/** Prefer HTTPS in scan suggestions only; never rewrite a checkout or a manually supplied remote. */
function scanRegistrationUrl(value) {
  if (typeof value !== 'string') return undefined
  const url = value.trim().replace(/^git\+/, '')
  if (!url) return undefined
  // Match only GitHub's public SSH endpoints and owner/repository paths (not host aliases or custom ports).
  const match = /^(?:git@github\.com:|ssh:\/\/git@(?:github\.com(?::22)?|ssh\.github\.com:443)\/)([a-z\d-]+)\/([\w.-]+)\/?$/i.exec(url)
  if (!match || match[2] === '.' || match[2] === '..') return url
  return `https://github.com/${match[1]}/${match[2]}`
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
        const facts = await checkoutInfo(options.hint, options.timeout)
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
        const facts = await checkoutInfo(current.directory, options.timeout)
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
