import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createOperations } from '../src/operations.js'

// Regression: the DSH service process has no DSH_PROFILE_DIR (dsh-shell-env only sets it
// in the shells it spawns), so the Host context must decide which profile the page reads.
test('reads the active profile from the host context', async (t) => {
  const base = await mkdtemp(join(tmpdir(), 'dki-profile-'))
  const profile = join(base, 'profiles', 'web')
  await mkdir(profile, { recursive: true })
  await writeFile(join(profile, 'package.json'), JSON.stringify({
    name: 'web', version: '0.0.0', dependencies: {},
  }, null, 2))

  const previous = {
    DSH_HOME: process.env.DSH_HOME,
    DSH_PROFILE_DIR: process.env.DSH_PROFILE_DIR,
    DSH_PROFILE: process.env.DSH_PROFILE,
  }
  delete process.env.DSH_PROFILE_DIR
  delete process.env.DSH_PROFILE
  t.after(async () => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
    await rm(base, { recursive: true, force: true })
  })

  const store = {
    path: join(base, 'registry.json'),
    repos: () => [],
    settings: () => ({ scanRoots: [], gitTimeoutMs: 5000, autoCheckMinutes: 10 }),
  }
  const expected = { name: 'web', dir: profile }

  // The Host passes the profile as a context value...
  const listed = await createOperations({ profileContext: expected }, store).list()
  assert.deepEqual(listed.profile, expected)
  assert.deepEqual(listed.repos, [], 'an empty registry lists no repositories')

  // ...and services not listed in `inject` are reached through the context accessor.
  const viaService = { get: (name) => (name === 'profileContext' ? expected : undefined) }
  assert.deepEqual((await createOperations(viaService, store).list()).profile, expected)
})
