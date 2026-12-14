import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  authenticatedGithubFetch,
  createGithubAuth,
  githubTokenPath,
  publicGithubAuth,
  resolveGithubToken,
  validGithubToken,
} from '../src/github-auth.js'

const TOKEN = 'a'.repeat(40)
const OTHER_TOKEN = 'b'.repeat(40)

async function tokenFile(t, contents) {
  const directory = await mkdtemp(join(tmpdir(), 'dki-github-auth-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const path = join(directory, 'github-token')
  if (contents !== undefined) await writeFile(path, contents)
  return path
}

function recorder() {
  const calls = []
  const fetch = async (input, init = {}) => {
    const headers = new Headers(input instanceof Request ? input.headers : init?.headers)
    calls.push({ input, headers })
    return Response.json({ ok: true })
  }
  return { calls, fetch }
}

test('the token path lives beside the registry', () => {
  assert.equal(githubTokenPath('/home/example/.dsh'), '/home/example/.dsh/dk-dsh-installer/github-token')
})

test('token input is trimmed and obviously invalid values are rejected', () => {
  assert.equal(validGithubToken(`\n ${TOKEN} \n`), TOKEN)
  assert.equal(validGithubToken(''), undefined)
  assert.equal(validGithubToken('short'), undefined)
  assert.equal(validGithubToken(`${TOKEN.slice(0, 20)} ${TOKEN.slice(20)}`), undefined)
  assert.equal(validGithubToken(`https://github.com/${TOKEN}`), undefined)
  assert.equal(validGithubToken('https://api.github.com/'), undefined)
  assert.equal(validGithubToken(undefined), undefined)
  assert.equal(validGithubToken(`${TOKEN}\u0000`), undefined)
})

test('the token file wins over both environment variables and is re-read', async (t) => {
  const tokenPath = await tokenFile(t, `${TOKEN}\n`)
  const resolution = await resolveGithubToken({
    tokenPath,
    env: { DSH_INSTALLER_GITHUB_TOKEN: OTHER_TOKEN, GITHUB_TOKEN: OTHER_TOKEN },
  })
  assert.equal(resolution.authenticated, true)
  assert.equal(resolution.token, TOKEN)
  assert.equal(resolution.source, 'file')
  assert.equal(resolution.reference, tokenPath)
})

test('a missing token file falls back to the dedicated variable and then GITHUB_TOKEN', async (t) => {
  const tokenPath = await tokenFile(t)
  const dedicated = await resolveGithubToken({
    tokenPath,
    env: { DSH_INSTALLER_GITHUB_TOKEN: OTHER_TOKEN, GITHUB_TOKEN: TOKEN },
  })
  assert.equal(dedicated.source, 'environment')
  assert.equal(dedicated.reference, 'DSH_INSTALLER_GITHUB_TOKEN')
  assert.equal(dedicated.token, OTHER_TOKEN)

  const generic = await resolveGithubToken({ tokenPath, env: { GITHUB_TOKEN: TOKEN } })
  assert.equal(generic.source, 'environment')
  assert.equal(generic.reference, 'GITHUB_TOKEN')
  assert.equal(generic.token, TOKEN)
})

test('no configured token keeps anonymous requests', async (t) => {
  const tokenPath = await tokenFile(t)
  const resolution = await resolveGithubToken({ tokenPath, env: {}, readCliToken: async () => undefined })
  assert.equal(resolution.authenticated, false)
  assert.equal(resolution.token, undefined)
  assert.equal(resolution.source, undefined)
})

// [small/spec] Installer self-update: fake gh credentials, never consult the developer account.
test('gh login is reused only for GitHub API and is never returned in page status', async (t) => {
  const { calls, fetch } = recorder()
  let lookups = 0
  const auth = createGithubAuth({ fetch, tokenPath: await tokenFile(t), env: {}, readCliToken: async () => { lookups++; return TOKEN } })
  await auth.fetch('https://example.org/demo.tgz')
  assert.equal(lookups, 0)
  await auth.fetch('https://api.github.com/repos/example/demo')
  assert.equal(calls[1].headers.get('authorization'), `Bearer ${TOKEN}`)
  const status = await auth.status()
  assert.equal(status.source, 'cli')
  assert.equal(JSON.stringify(status).includes(TOKEN), false)
})

test('[small/spec] explicit credentials prevent implicit gh account selection', async (t) => {
  const tokenPath = await tokenFile(t)
  const readCliToken = async () => OTHER_TOKEN
  const resolve = (env) => resolveGithubToken({ tokenPath, env, readCliToken })
  assert.equal((await resolve({ GITHUB_TOKEN: TOKEN })).token, TOKEN)
  assert.equal((await resolve({ GITHUB_TOKEN: 'invalid' })).authenticated, false)
  await writeFile(tokenPath, TOKEN)
  assert.equal((await resolve({})).token, TOKEN)
})

test('[small/spec] an unavailable CLI leaves anonymous API access intact', async (t) => {
  const auth = createGithubAuth({ tokenPath: await tokenFile(t), env: {}, readCliToken: async () => { throw new Error('unavailable') } })
  assert.equal((await auth.status()).authenticated, false)
})

test('an invalid token file is rejected instead of falling through to the environment', async (t) => {
  const tokenPath = await tokenFile(t, 'https://example.com/not-a-token\n')
  const resolution = await resolveGithubToken({
    tokenPath,
    env: { DSH_INSTALLER_GITHUB_TOKEN: OTHER_TOKEN },
  })
  assert.equal(resolution.authenticated, false)
  assert.equal(resolution.invalid, true)
  assert.equal(resolution.source, 'file')
  assert.equal(resolution.token, undefined)
})

test('authorization is attached only to HTTPS api.github.com requests', async () => {
  const { calls, fetch } = recorder()
  const wrapped = authenticatedGithubFetch(fetch, {
    resolveToken: async () => ({ authenticated: true, token: TOKEN }),
  })

  await wrapped('https://api.github.com/repos/acme/demo/git/ref/heads/main')
  await wrapped('https://github.com/acme/demo')
  await wrapped('https://raw.githubusercontent.com/acme/demo/main/package.json')
  await wrapped('https://example.com/dk-dsh-demo-0.0.1.tgz')
  await wrapped('https://api.github.com.evil.example/repos/acme/demo')
  await wrapped('http://api.github.com/repos/acme/demo')
  await wrapped('https://api.github.com:8443/repos/acme/demo')

  assert.equal(calls[0].headers.get('authorization'), `Bearer ${TOKEN}`)
  for (const call of calls.slice(1)) {
    assert.equal(call.headers.get('authorization'), null)
  }
})

test('the wrapper preserves existing headers and supports Request input', async () => {
  const { calls, fetch } = recorder()
  const wrapped = authenticatedGithubFetch(fetch, {
    resolveToken: async () => ({ authenticated: true, token: TOKEN }),
  })

  await wrapped('https://api.github.com/repos/acme/demo', { headers: { 'x-test': 'one' } })
  assert.equal(calls[0].headers.get('authorization'), `Bearer ${TOKEN}`)
  assert.equal(calls[0].headers.get('x-test'), 'one')

  await wrapped(new Request('https://api.github.com/repos/acme/demo', { headers: { 'x-test': 'two' } }))
  assert.ok(calls[1].input instanceof Request)
  assert.equal(calls[1].headers.get('authorization'), `Bearer ${TOKEN}`)
  assert.equal(calls[1].headers.get('x-test'), 'two')
})

test('a token lookup failure degrades to an anonymous request', async () => {
  const { calls, fetch } = recorder()
  const wrapped = authenticatedGithubFetch(fetch, {
    resolveToken: async () => { throw new Error('token unavailable') },
  })
  await wrapped('https://api.github.com/repos/acme/demo')
  assert.equal(calls[0].headers.get('authorization'), null)
})

test('the facade re-reads the file per request and never exposes the token in status', async (t) => {
  const tokenPath = await tokenFile(t, TOKEN)
  const { calls, fetch } = recorder()
  const auth = createGithubAuth({ fetch, tokenPath, env: {} })

  await auth.fetch('https://api.github.com/repos/acme/demo')
  await writeFile(tokenPath, OTHER_TOKEN)
  await auth.fetch('https://api.github.com/repos/acme/demo')
  await auth.fetch('https://example.com/acme/demo.tgz')

  assert.equal(calls[0].headers.get('authorization'), `Bearer ${TOKEN}`)
  assert.equal(calls[1].headers.get('authorization'), `Bearer ${OTHER_TOKEN}`)
  assert.equal(calls[2].headers.get('authorization'), null)

  const status = await auth.status()
  assert.deepEqual(status, {
    authenticated: true,
    source: 'file',
    reference: tokenPath,
    anonymousLimit: 60,
    authenticatedLimit: 5000,
  })
  assert.equal(JSON.stringify(status).includes(TOKEN), false)
  assert.equal(JSON.stringify(status).includes(OTHER_TOKEN), false)
})

test('the public status object carries limits but not the resolved token', () => {
  const status = publicGithubAuth({ authenticated: true, source: 'environment', reference: 'GITHUB_TOKEN', token: TOKEN })
  assert.equal(status.authenticated, true)
  assert.equal(status.reference, 'GITHUB_TOKEN')
  assert.equal(status.anonymousLimit, 60)
  assert.equal(status.authenticatedLimit, 5000)
  assert.equal(JSON.stringify(status).includes(TOKEN), false)
})
