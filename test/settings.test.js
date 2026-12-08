import test from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_SETTINGS, normalizeSettings } from '../src/model.js'

test('TLS and installer source settings keep safe defaults', () => {
  assert.deepEqual(normalizeSettings({}), { ...DEFAULT_SETTINGS })
  assert.equal(DEFAULT_SETTINGS.skipTlsVerify, false)
  assert.equal(DEFAULT_SETTINGS.gitCaFile, '')
  assert.equal(DEFAULT_SETTINGS.httpsProxy, '')
  assert.equal(DEFAULT_SETTINGS.installerTarball, '')
})

test('settings accept CA file, proxy, explicit skip verification and a tarball source', () => {
  const settings = normalizeSettings({
    caFile: ' /tmp/network-ca.pem ',
    proxy: 'http://127.0.0.1:7890',
    insecureSkipTlsVerify: true,
    installerTarballUrl: 'https://example.com/dk-dsh-installer.tgz',
  })
  assert.equal(settings.gitCaFile, '/tmp/network-ca.pem')
  assert.equal(settings.httpsProxy, 'http://127.0.0.1:7890')
  assert.equal(settings.skipTlsVerify, true)
  assert.equal(settings.installerTarball, 'https://example.com/dk-dsh-installer.tgz')
})
