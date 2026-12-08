import test from 'node:test'
import assert from 'node:assert/strict'
import { transportEnvironment } from '../src/git.js'
import { isCertificateFailure } from '../src/tls.js'

test('certificate-chain failures are distinct from ordinary network failures', () => {
  assert.equal(isCertificateFailure('fatal: unable to access: SSL certificate problem: unable to get local issuer certificate'), true)
  assert.equal(isCertificateFailure('OpenSSL verify result: unable to get local issuer certificate (20)'), true)
  assert.equal(isCertificateFailure('Node error: UNABLE_TO_VERIFY_LEAF_SIGNATURE'), true)
  assert.equal(isCertificateFailure(new Error('fetch failed')), false)
  assert.equal(isCertificateFailure('getaddrinfo ENOTFOUND github.com'), false)
  assert.equal(isCertificateFailure(undefined), false)
})

test('transport overrides are child-only and off by default', () => {
  assert.deepEqual(transportEnvironment({}), {})
  assert.equal(transportEnvironment({ skipTlsVerify: false }).GIT_SSL_NO_VERIFY, undefined)

  const env = transportEnvironment({
    gitCaFile: '/tmp/network-ca.pem',
    httpsProxy: 'http://127.0.0.1:7890',
    skipTlsVerify: true,
  })
  assert.equal(env.GIT_SSL_CAINFO, '/tmp/network-ca.pem')
  assert.equal(env.NODE_EXTRA_CA_CERTS, '/tmp/network-ca.pem')
  assert.equal(env.npm_config_cafile, '/tmp/network-ca.pem')
  assert.equal(env.GIT_SSL_NO_VERIFY, '1')
  assert.equal(env.NODE_TLS_REJECT_UNAUTHORIZED, '0')
  assert.equal(env.npm_config_strict_ssl, 'false')
  assert.equal(env.HTTPS_PROXY, 'http://127.0.0.1:7890')
  assert.equal(env.https_proxy, 'http://127.0.0.1:7890')
  assert.equal(env.npm_config_https_proxy, 'http://127.0.0.1:7890')
})
