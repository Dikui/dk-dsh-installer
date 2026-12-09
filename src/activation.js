import { createRequire } from 'node:module'
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

/**
 * Restart-free activation: mount a freshly installed plugin into the running
 * composition through an installer-owned Include subtree.
 *
 * A restart is only needed when the running process cannot pick the new code
 * up at all (HMR refused it, the bundle is only composed at boot, or the
 * package needs a restart-only row such as `config`). Everything else can be
 * mounted here for the current process; the profile's bundle layer stays the
 * durable owner and loads the same rows on the next boot, so the mount never
 * changes what a restart would do.
 *
 * The Include subclass replaces the base class's profile-agnostic resolution:
 * tree rows reach `import()` as bare package names, which the loader would
 * resolve against its own closure instead of the profile the package was
 * installed into. Resolving here to a `file://` URL keeps closure-hosted
 * loaders working. `write()` is suppressed because the loader would otherwise
 * persist the runtime-only tree back to the input file.
 */
const INCLUDE_PLUGIN = '@deepseek-ai/cordis-plugin-include'
const HOT_DIRECTORY = '.dk-dsh-installer'
// Cordis declares FiberState as a const enum; the numeric values are stable.
const FAILED_FIBER_STATE = 3
// One activation may not hold an install request forever; a wedged mount
// (waiting for a service nothing provides) falls back to restart activation.
const ACTIVATION_TIMEOUT_MS = Number(process.env.DKI_ACTIVATION_TIMEOUT_MS) || 15000

/**
 * Runtime activation records, keyed by profile and package. Kept on
 * `globalThis` so a Host plugin reload does not lose the live mounts it owns.
 * @type {Map<string, any>}
 */
const activations = globalThis[Symbol.for('dk-dsh-installer.activations')] ??= new Map()
/** Packages whose host import must resolve to a no-op shim (client-only plugins). */
const shimNames = new Set()
let hotTreeClass
let hotSequence = 0

class ActivationTimeout extends Error {}

/**
 * Registry key for one package in one profile.
 * @param {string} profileDir - Profile directory.
 * @param {string} packageName - Package name.
 * @returns {string} Key.
 */
function activationKey(profileDir, packageName) {
  return `${profileDir}\u0000${packageName}`
}

/**
 * Whether a loader entry's fiber is alive.
 * @param {any} fiber - Fiber or entry handle.
 * @returns {boolean} True when the fiber can still serve.
 */
function isLiveFiber(fiber) {
  if (fiber === null || typeof fiber !== 'object') return false
  if ('uid' in fiber && fiber.uid === null) return false
  if (typeof fiber.state === 'number' && fiber.state >= FAILED_FIBER_STATE) return false
  return true
}

/**
 * Insert rows of a bundle patch, or the first reason the patch cannot be
 * replayed as plain rows. Anything beyond `id`/`name` pairs (config blocks,
 * switch rows, expressions, incomplete rows) is deferred to a restart: the
 * mount must not silently drop what the bundle layer would apply.
 * @param {string} text - Patch file contents.
 * @returns {{ rows: { id: string, name: string }[], blocker: string | null, key?: string }} Scan result.
 */
export function scanPatch(text) {
  const rows = []
  let pending = null
  // A row at column 0 targets an existing entry (how a patch disables one);
  // only rows inside `- insert:` bring a plugin in.
  let topLevelRow = false
  // Split on CRLF too: a Windows-authored comment would otherwise survive the
  // strip and match none of the row shapes.
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, '').trimEnd()
    if (line.trim() === '') continue
    if (/^-\s+insert:\s*$/.test(line)) continue
    if (/^-\s+id:\s*\S+\s*$/.test(line)) {
      topLevelRow = true
      continue
    }
    const id = /^\s+-\s+id:\s*(\S+)\s*$/.exec(line)
    if (id !== null) {
      if (pending !== null) return { rows, blocker: 'patch-incomplete' }
      // Loader rows quote ids often enough that the quotes must not leak into
      // the mounted id.
      pending = id[1].replace(/^['"]|['"]$/g, '')
      continue
    }
    const name = /^\s+name:\s*['"]?([^'"\s]+)['"]?\s*$/.exec(line)
    if (name !== null && pending !== null) {
      rows.push({ id: pending, name: name[1] })
      pending = null
      continue
    }
    const leaf = /^\s*(?:-\s+)?([A-Za-z_][\w-]*)\s*:/.exec(line)
    const key = leaf?.[1]
    if (key === 'config') return { rows, blocker: 'patch-config', key }
    if (key === 'disabled' || key === 'enabled') return { rows, blocker: 'patch-disabled', key }
    if (topLevelRow) return { rows, blocker: 'patch-other', key: 'id' }
    return { rows, blocker: 'patch-other', key }
  }
  if (pending !== null) return { rows, blocker: 'patch-incomplete' }
  if (topLevelRow) return { rows, blocker: 'patch-other', key: 'id' }
  if (rows.length === 0) return { rows, blocker: 'patch-empty' }
  return { rows, blocker: null }
}

/**
 * Patch files a package declares, relative to its root.
 * @param {any} manifest - Installed package.json.
 * @returns {string[]} Declared files, empty when the package declares none.
 */
function declaredPatchFiles(manifest) {
  const declared = manifest?.dsh?.bundle?.patch
  if (typeof declared === 'string' && declared.length > 0) return [declared]
  if (Array.isArray(declared)) return declared.filter((file) => typeof file === 'string' && file.length > 0)
  return []
}

/**
 * Resolve a row's package name to the entry URL of the profile's copy.
 * @param {string} profileDir - Profile directory.
 * @param {string} name - Bare package name or a specifier the base class owns.
 * @returns {string} Resolvable specifier.
 */
export function resolveProfileEntry(profileDir, name) {
  if (!name || name.startsWith('.') || name.startsWith('cordis:') || name.startsWith('file://')) return name
  const packageDir = join(profileDir, 'node_modules', ...name.split('/'))
  try {
    return pathToFileURL(createRequire(join(profileDir, 'package.json')).resolve(name)).href
  } catch {
    // Clients of packages with an `exports`-only shape still resolve here.
    return pathToFileURL(join(packageDir, 'index.js')).href
  }
}

/**
 * Load the loader's include plugin, or null when this host cannot hot-mount.
 * @returns {Promise<Function | null>} The subclass, built once per process.
 */
async function loadHotTreeClass() {
  if (hotTreeClass !== undefined) return hotTreeClass
  try {
    const module = await import(INCLUDE_PLUGIN)
    const Include = module.Include ?? module.default?.Include ?? module.default
    if (typeof Include !== 'function') throw new Error('include plugin exports no class')
    hotTreeClass = class InstallerHotTree extends Include {
      /**
       * @param {any[]} args - Base-class constructor arguments.
       */
      constructor(...args) {
        super(...args)
        this.installerProfileDir = dirname(dirname(fileURLToPath(args[1].path)))
      }

      /** Runtime-only mount list; the bundle layer owns persistence. */
      write() {}

      /**
       * @param {string} name - Row package name.
       * @param {any} getOuterStack - Base-class resolution hook.
       * @returns {any} Imported module.
       */
      import(name, getOuterStack) {
        if (shimNames.has(name)) return { name, apply: () => {} }
        return super.import(resolveProfileEntry(this.installerProfileDir, name), getOuterStack)
      }
    }
  } catch {
    hotTreeClass = null
  }
  return hotTreeClass
}

/**
 * Drop mount files whose host process is gone. A mount file only matters while
 * the process that wrote it runs; leftovers must not accumulate per install.
 * @param {string} dir - Hot directory.
 * @returns {Promise<void>} Resolves when tidied.
 */
async function tidyHotDirectory(dir) {
  let names
  try {
    names = await readdir(dir)
  } catch {
    return
  }
  for (const name of names) {
    const match = /^hot-(\d+)-\d+\.yml$/.exec(name)
    if (match === null || Number(match[1]) === process.pid) continue
    let alive = true
    try {
      process.kill(Number(match[1]), 0)
    } catch {
      alive = false
    }
    if (!alive) await rm(join(dir, name), { force: true }).catch(() => {})
  }
}

/**
 * Wait for an activation to settle, failing instead of hanging.
 * @template T
 * @param {Promise<T>} awaitable - Settles when the mount settles.
 * @returns {Promise<T>} Result.
 */
async function raceActivationTimeout(awaitable) {
  let timer
  try {
    return await Promise.race([
      awaitable,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new ActivationTimeout(`activation did not settle within ${ACTIVATION_TIMEOUT_MS}ms`)), ACTIVATION_TIMEOUT_MS)
        timer.unref?.()
      }),
    ])
  } finally {
    clearTimeout(timer)
  }
}

/** @param {string} name @returns {string} Single-quoted YAML scalar. */
function yamlQuoted(name) {
  return name.replace(/'/g, "''")
}

/**
 * Record one attempt. Every attempt is kept, so the page can explain a
 * deferred or failed activation for as long as this process runs.
 * @param {string} profileDir - Profile directory.
 * @param {string} packageName - Package name.
 * @param {{ kind: string, reason?: string, detail?: string, file?: string, handle?: any }} outcome - Result.
 * @returns {{ kind: string, reason?: string, detail?: string }} Public view.
 */
function remember(profileDir, packageName, outcome) {
  activations.set(activationKey(profileDir, packageName), {
    packageName,
    at: new Date().toISOString(),
    ...outcome,
  })
  return {
    kind: outcome.kind,
    ...(outcome.reason === undefined ? {} : { reason: outcome.reason }),
    ...(outcome.detail === undefined ? {} : { detail: outcome.detail }),
  }
}

/**
 * Mount the freshly installed package into the running composition.
 * @param {any} ctx - Host context able to add child plugins.
 * @param {string} profileDir - Profile directory the package was installed into.
 * @param {string} packageName - Package name.
 * @returns {Promise<{ kind: 'live' | 'deferred' | 'unsupported' | 'failed', reason?: string, detail?: string }>} Outcome.
 */
export async function attemptActivation(ctx, profileDir, packageName) {
  const packageRoot = join(profileDir, 'node_modules', packageName)
  let manifest
  try {
    manifest = JSON.parse(await readFile(join(packageRoot, 'package.json'), 'utf8'))
  } catch {
    return remember(profileDir, packageName, { kind: 'failed', reason: 'missing-package' })
  }

  const declared = declaredPatchFiles(manifest)
  const sources = declared.length > 0 ? declared : ['cordis.patch.yml']
  const texts = []
  for (const file of sources) {
    try {
      texts.push(await readFile(join(packageRoot, file), 'utf8'))
    } catch {
      // All or nothing: the host skips the entire bundle for one unreadable
      // overlay file, so mounting the readable remainder would show live what
      // the next boot never loads.
      if (declared.length > 0) return remember(profileDir, packageName, { kind: 'failed', reason: 'patch-unreadable', detail: file })
      texts.length = 0
      break
    }
  }

  let rows
  if (texts.length > 0) {
    const scan = scanPatch(texts.join('\n'))
    if (scan.blocker !== null) return remember(profileDir, packageName, { kind: 'deferred', reason: scan.blocker, detail: scan.key })
    rows = scan.rows
  } else if (declared.length > 0) {
    return remember(profileDir, packageName, { kind: 'failed', reason: 'patch-unreadable', detail: sources[0] })
  } else if (manifest?.dsh?.client !== undefined && manifest?.dsh?.bundle === undefined) {
    // Client-only plugins (dsh.client, no dsh.bundle) never get a loader entry,
    // so client-modules would never serve their bundle. A no-op host shim under
    // the package's name is the whole activation.
    shimNames.add(packageName)
    rows = [{ id: `client-${packageName.replace(/[^A-Za-z0-9_.-]/g, '-')}`, name: packageName }]
  } else {
    return remember(profileDir, packageName, { kind: 'failed', reason: 'no-bundle' })
  }
  if (rows.length === 0) return remember(profileDir, packageName, { kind: 'deferred', reason: 'patch-empty' })

  const dir = join(profileDir, HOT_DIRECTORY)
  await mkdir(dir, { recursive: true, mode: 0o700 }).catch(() => {})
  await tidyHotDirectory(dir)

  if (typeof ctx?.plugin !== 'function') return remember(profileDir, packageName, { kind: 'unsupported', reason: 'no-context' })

  const HotTree = await loadHotTreeClass()
  if (HotTree === null) return remember(profileDir, packageName, { kind: 'unsupported', reason: 'include-unavailable' })

  hotSequence += 1
  const file = join(dir, `hot-${process.pid}-${hotSequence}.yml`)
  const yml = rows
    .map((row) => `- id: 'dki-${yamlQuoted(row.id)}'\n  name: '${yamlQuoted(row.name)}'\n`)
    .join('')
  await writeFile(file, yml, { mode: 0o600 })

  let handle
  try {
    handle = ctx.plugin(HotTree, { path: pathToFileURL(file).href })
    await raceActivationTimeout(handle.await())
  } catch (error) {
    // A failed or wedged mount must leave nothing behind: the disposed subtree
    // stops retrying the import, and the input file is removed.
    try {
      await handle?.dispose?.()
    } catch { /* best effort */ }
    await rm(file, { force: true }).catch(() => {})
    const message = error instanceof Error ? error.message : String(error)
    const timedOut = error instanceof ActivationTimeout
    return remember(profileDir, packageName, {
      kind: 'failed',
      reason: timedOut ? 'mount-timeout' : 'mount-failed',
      detail: message.slice(0, 600),
    })
  }
  if (!isLiveFiber(handle)) {
    try {
      await handle?.dispose?.()
    } catch { /* best effort */ }
    await rm(file, { force: true }).catch(() => {})
    return remember(profileDir, packageName, { kind: 'failed', reason: 'mount-failed' })
  }
  return remember(profileDir, packageName, { kind: 'live', file, handle })
}

/**
 * The current process's activation of one package, if it was attempted here.
 * A mount whose fiber died (Host plugin reload, teardown) is reported as
 * failed so the page stops calling it live.
 * @param {string} profileDir - Profile directory.
 * @param {string} packageName - Package name.
 * @returns {{ kind: string, reason?: string, detail?: string } | undefined} Public view.
 */
export function activationState(profileDir, packageName) {
  const record = activations.get(activationKey(profileDir, packageName))
  if (record === undefined) return undefined
  if (record.kind === 'live' && !isLiveFiber(record.handle)) {
    return { kind: 'failed', reason: 'mount-stopped' }
  }
  return {
    kind: record.kind,
    ...(record.reason === undefined ? {} : { reason: record.reason }),
    ...(record.detail === undefined ? {} : { detail: record.detail }),
  }
}

/**
 * Drop one package's mount, e.g. before an uninstall.
 * @param {string} profileDir - Profile directory.
 * @param {string} packageName - Package name.
 * @returns {Promise<void>} Resolves when the mount is gone.
 */
export async function disposeActivation(profileDir, packageName) {
  const record = activations.get(activationKey(profileDir, packageName))
  if (record === undefined) return
  activations.delete(activationKey(profileDir, packageName))
  shimNames.delete(packageName)
  try {
    await record.handle?.dispose?.()
  } catch { /* best effort */ }
  if (typeof record.file === 'string') await rm(record.file, { force: true }).catch(() => {})
}
