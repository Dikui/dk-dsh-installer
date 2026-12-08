import test from 'node:test'
import assert from 'node:assert/strict'
import { INSTALLER_PACKAGE, readUpstreamInstaller } from '../src/installer-update.js'

const commit = 'a'.repeat(40)
const manifest = {
  name: INSTALLER_PACKAGE,
  version: '9.9.9',
  dsh: { bundle: { patch: './cordis.patch.yml' } },
}

function installFetch(calls, { raw = false } = {}) {
  return async (url) => {
    calls.push(url)
    if (url.endsWith('/git/ref/heads/main')) {
      return Response.json({ ref: 'refs/heads/main', object: { type: 'commit', sha: commit } })
    }
    if (url.includes(`/contents/package.json?ref=${commit}`)) {
      if (raw) return Response.json(manifest)
      return Response.json({
        encoding: 'base64',
        content: Buffer.from(JSON.stringify(manifest), 'utf8').toString('base64'),
      })
    }
    throw new Error(`unexpected URL: ${url}`)
  }
}

test('reads the Installer manifest through api.github.com only', async () => {
  const calls = []
  const result = await readUpstreamInstaller(installFetch(calls))
  assert.equal(result.commit, commit)
  assert.equal(result.manifest.version, '9.9.9')
  assert.equal(calls.length, 2)
  for (const url of calls) assert.match(url, /^https:\/\/api\.github\.com\//)
  assert.equal(calls.some((url) => url.includes('raw.githubusercontent.com')), false)
})

test('accepts a plain manifest payload as well as base64 contents', async () => {
  const calls = []
  const result = await readUpstreamInstaller(installFetch(calls, { raw: true }))
  assert.equal(result.manifest.name, INSTALLER_PACKAGE)
  assert.equal(result.manifest.version, '9.9.9')
})
