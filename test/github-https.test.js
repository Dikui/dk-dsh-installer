// Offline regression: a loopback Git HTTP backend replaces GitHub. Rewrite only
// the host and privileged port; Git still performs DNS override and TLS checks.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:https'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createOperations } from '../src/operations.js'
import { cloneRepo, fetchBranch } from '../src/git.js'

test('connection probe overrides a stale IP, verifies TLS and cleans up', async (t) => {
  if (process.platform === 'win32') return t.skip('POSIX Git shim')
  const dir = mkdtempSync(join(tmpdir(), 'installer-https-'))
  const original = process.env
  process.env = { ...original, TMPDIR: dir, HOME: dir, GIT_CONFIG_NOSYSTEM: '1', NO_PROXY: '*', no_proxy: '*' }
  t.after(() => { process.env = original; rmSync(dir, { recursive: true, force: true }) })
  const run = (file, ...args) => execFileSync(file, args, { cwd: dir, stdio: 'pipe' }).toString().trim()
  const git = run('which', 'git')
  const ca = join(dir, 'ca.pem')
  const key = join(dir, 'key.pem')
  run('openssl', 'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-keyout', key,
    '-out', ca, '-subj', '/CN=repo.invalid', '-addext', 'subjectAltName=DNS:repo.invalid')
  run(git, 'init', '-q', '-b', 'main', 'seed')
  run(git, '-C', 'seed', '-c', 'user.name=Tester', '-c', 'user.email=test@users.noreply.github.com', 'commit', '--allow-empty', '-qm', 'init')
  const head = run(git, '-C', 'seed', 'rev-parse', 'HEAD')
  run(git, 'clone', '--bare', 'seed', 'r.git')
  const server = createServer({ key: run('openssl', 'pkey', '-in', key), cert: run('openssl', 'x509', '-in', ca) }, async (req, res) => {
    const url = new URL(req.url, 'https://repo.invalid')
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const input = Buffer.concat(chunks)
    const out = execFileSync(git, ['http-backend'], { input, cwd: dir, env: {
      ...process.env, GIT_PROJECT_ROOT: dir, GIT_HTTP_EXPORT_ALL: '1', REMOTE_ADDR: '127.0.0.1',
      PATH_INFO: '/r.git/' + url.pathname.split('.git/')[1], REQUEST_METHOD: req.method,
      QUERY_STRING: url.search.slice(1), CONTENT_TYPE: req.headers['content-type'] ?? '', CONTENT_LENGTH: String(input.length),
    } })
    const end = out.indexOf('\r\n\r\n')
    res.setHeader('Content-Type', out.subarray(0, end).toString().match(/Content-Type: ([^\r\n]+)/i)[1])
    res.end(out.subarray(end + 4))
  })
  await new Promise((resolve, reject) => server.on('error', reject).listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const host = `repo.invalid:${server.address().port}`
  run(git, 'config', '--global', 'http.curloptResolve', `${host}:127.0.0.2`)
  writeFileSync(join(dir, 'git'), `#!${process.execPath}
    const args = process.argv.slice(2).map(arg => arg.replaceAll('github.com:443', '${host}').replaceAll('https://github.com/', 'https://${host}/'))
    const result = require('node:child_process').spawnSync(${JSON.stringify(git)}, args, {stdio:'inherit'})
    process.exit(result.status ?? 1)
  `, { mode: 0o755 })
  process.env.PATH = `${dir}:${original.PATH}`
  const ops = createOperations({}, { settings: () => ({ gitTimeoutMs: 10000 }) })
  const settings = { githubIp: '127.0.0.1', gitCaFile: ca }
  assert.deepEqual(await ops.testConnection(settings), { head })
  const url = 'https://github.com/example/plugin.git'
  const checkout = join(dir, 'checkout')
  const clone = await cloneRepo(url, checkout, 10000, settings)
  assert.ok(clone.ok, clone.stderr)
  run(git, '-C', checkout, 'config', 'http.curloptResolve', `${host}:127.0.0.2`)
  const fetch = await fetchBranch(checkout, 'main', 10000, settings, url)
  assert.ok(fetch.ok, fetch.stderr)
  assert.equal(run(git, '-C', checkout, 'rev-parse', 'origin/main'), head)
  assert.equal(run(git, '-C', checkout, 'config', '--local', 'http.curloptResolve'), `${host}:127.0.0.2`)
  await assert.rejects(ops.testConnection({ ...settings, githubIp: '' }), { detail: 'github.com: ls-remote failed' })
  await assert.rejects(ops.testConnection({ githubIp: settings.githubIp }), { code: 'tls-certificate' })
  assert.deepEqual(readdirSync(dir).filter(name => name.startsWith('dki-connect-')), [])
})
