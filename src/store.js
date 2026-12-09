import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { normalizeRegistry, normalizeSettings } from './model.js'

/**
 * The DSH home directory, matching the host's default.
 * @returns {string} Absolute directory.
 */
export function dshHome() {
  const configured = process.env.DSH_HOME
  return configured !== undefined && configured.trim().length > 0 ? configured.trim() : join(homedir(), '.dsh')
}

/**
 * The installer registry path. It is intentionally outside any profile, so one
 * registry can serve every profile on this machine.
 * @returns {string} Absolute file path.
 */
export function registryPath() {
  return join(dshHome(), 'dk-dsh-installer', 'registry.json')
}

/** @param {string} path @returns {string} Safe temporary sibling. */
function temporaryPath(path) {
  return `${path}.${process.pid}.${Date.now()}.tmp`
}

/**
 * Open the on-disk registry. A corrupt document is moved aside instead of
 * blocking the page forever; writes are serialized and atomic.
 * @param {{ logger?: { warn?: (message: string) => void } }} [ctx] - Host context.
 * @returns {Promise<Record<string, any>>} Store facade.
 */
export async function openStore(ctx) {
  const path = registryPath()
  let state = normalizeRegistry(undefined)
  try {
    const raw = await readFile(path, 'utf8')
    state = normalizeRegistry(JSON.parse(raw))
  } catch (error) {
    if (error?.code !== 'ENOENT') {
      ctx?.logger?.warn?.(`[dk-dsh-installer] could not read ${path}: ${error instanceof Error ? error.message : String(error)}`)
      try {
        await rename(path, `${path}.corrupt-${Date.now()}`)
      } catch {
        // A read-only or missing parent leaves no corrupt file to move.
      }
    }
  }

  let queue = Promise.resolve()
  const persist = () => {
    const write = async () => {
      await mkdir(dirname(path), { recursive: true, mode: 0o700 })
      const temporary = temporaryPath(path)
      await writeFile(temporary, `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 })
      await rename(temporary, path)
    }
    queue = queue.then(write, write)
    return queue
  }

  const clone = (value) => structuredClone(value)
  const find = (id) => state.repos.find((repo) => repo.id === id)
  const findTracking = (profileDir, packageName) => state.tracking.find(
    (record) => record.profileDir === profileDir && record.packageName === packageName,
  )

  return {
    path,
    state: () => clone(state),
    settings: () => clone(state.settings),
    repos: () => clone(state.repos),
    find: (id) => (find(id) === undefined ? undefined : clone(find(id))),
    tracking: () => clone(state.tracking),
    findTracking: (profileDir, packageName) => (
      findTracking(profileDir, packageName) === undefined ? undefined : clone(findTracking(profileDir, packageName))
    ),
    async addTracking(record) {
      if (findTracking(record.profileDir, record.packageName) !== undefined) throw new Error('duplicate')
      state.tracking.push(clone(record))
      await persist()
      return clone(record)
    },
    async updateTracking(id, patch) {
      const index = state.tracking.findIndex((record) => record.id === id)
      if (index < 0) return undefined
      state.tracking[index] = { ...state.tracking[index], ...clone(patch) }
      await persist()
      return clone(state.tracking[index])
    },
    async removeTracking(id) {
      const index = state.tracking.findIndex((record) => record.id === id)
      if (index < 0) return false
      state.tracking.splice(index, 1)
      await persist()
      return true
    },
    async add(repo) {
      if (find(repo.id) !== undefined || state.repos.some((item) => item.packageName === repo.packageName)) {
        throw new Error('duplicate')
      }
      state.repos.push(clone(repo))
      await persist()
      return clone(repo)
    },
    async update(id, patch) {
      const index = state.repos.findIndex((repo) => repo.id === id)
      if (index < 0) return undefined
      state.repos[index] = { ...state.repos[index], ...clone(patch) }
      await persist()
      return clone(state.repos[index])
    },
    async remove(id) {
      const index = state.repos.findIndex((repo) => repo.id === id)
      if (index < 0) return false
      state.repos.splice(index, 1)
      await persist()
      return true
    },
    async setSettings(next) {
      state.settings = normalizeSettings(next)
      await persist()
      return clone(state.settings)
    },
    close() {
      return queue
    },
  }
}
