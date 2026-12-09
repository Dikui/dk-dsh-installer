import { readFile, realpath } from 'node:fs/promises'
import { join, resolve, sep } from 'node:path'
import { parse } from 'yaml'

/** Read only the profile's own importer, never a different workspace importer or a transitive snapshot. */
export async function readProfileLock(dir) {
  try {
    const text = await readFile(join(dir, 'pnpm-lock.yaml'), 'utf8')
    const lock = parse(text, { maxAliasCount: 0 })
    if (lock === null || typeof lock !== 'object' || Array.isArray(lock)) throw new Error('expected a lockfile mapping')
    return { present: true, dependencies: lock.importers === undefined ? lock.dependencies : lock.importers?.['.']?.dependencies }
  } catch (error) {
    if (error.code === 'ENOENT') return {}
    return { error: `pnpm-lock.yaml: ${error.message}` }
  }
}

async function lockedLink(dir, ref) {
  if (typeof ref !== 'string' || !ref.startsWith('link:') || ref.length === 5) return undefined
  const target = resolve(dir, ref.slice(5))
  return realpath(target).catch(() => target)
}

/** A pnpm virtual store (even a custom one) materializes packages as node_modules/<name>. */
function directRedirect(moduleReal, name) {
  const installedSuffix = `${sep}${join('node_modules', name)}`
  return moduleReal !== undefined && !moduleReal.endsWith(installedSuffix) ? moduleReal : undefined
}

export async function inspectPackage(profile, name, spec) {
  const { dependencies } = profile.lock
  const entry = dependencies != null && Object.hasOwn(dependencies, name) ? dependencies[name] : undefined
  const resolution = typeof entry === 'string' ? entry : entry?.version
  const moduleDir = join(profile.dir, 'node_modules', name)
  const moduleReal = await realpath(moduleDir).catch(() => undefined)
  const developmentLink = directRedirect(moduleReal, name)
    ?? await lockedLink(profile.dir, resolution)
    ?? await lockedLink(profile.dir, spec)
  return { spec, resolution, moduleDir, moduleReal, developmentLink }
}
