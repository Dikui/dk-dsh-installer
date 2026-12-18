import assert from 'node:assert/strict'
import test from 'node:test'
import { githubOptions } from '../src/git.js'

test('only GitHub HTTPS on the standard port gets the override', () => {
  const settings = { githubIp: '192.0.2.3' }
  for (const url of ['https://github.com.example/r', 'https://github.com:8443/r', 'http://github.com/r',
    'https://github.com@other.test/r', 'git@github.com:a/b', 'https://api.github.com/r', '/local']) {
    assert.deepEqual(githubOptions(url, settings), [])
  }
  const url = 'https://github.com/a/b.git'
  assert.deepEqual(githubOptions(url, {}), [])
  assert.deepEqual(githubOptions(url, { githubIp: '' }), [])
  assert.deepEqual(githubOptions(url, settings), ['-c', 'http.https://github.com/.curloptResolve=',
    '-c', 'http.https://github.com/.curloptResolve=github.com:443:192.0.2.3'])
  assert.match(githubOptions('https://github.com:443/a/b', { githubIp: '2001:db8::1' }).at(-1), /443:\[2001:db8::1\]$/)
})
