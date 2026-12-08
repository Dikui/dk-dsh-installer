// Certificate failures arrive as free-form OpenSSL/Node/curl text from git and
// npm. Keep the list narrow enough that ordinary DNS, timeout and auth errors
// are not misreported as a TLS interception.
const CERTIFICATE_PATTERNS = [
  /UNABLE_TO_VERIFY_LEAF_SIGNATURE/i,
  /UNABLE_TO_GET_ISSUER_CERT(?:_LOCALLY)?/i,
  /SELF_SIGNED_CERT_IN_CHAIN/i,
  /DEPTH_ZERO_SELF_SIGNED_CERT/i,
  /CERT_HAS_EXPIRED/i,
  /CERT_NOT_YET_VALID/i,
  /ERR_TLS_CERT_ALTNAME_INVALID/i,
  /unable to get local issuer certificate/i,
  /unable to verify the first certificate/i,
  /self[- ]signed certificate/i,
  /certificate verify failed/i,
  /certificate has expired/i,
  /SSL certificate problem/i,
  /server certificate verification failed/i,
  /certificate chain/i,
  /untrusted certificate/i,
]

/**
 * Whether a command or fetch failure is a TLS certificate-chain failure.
 * Works on stderr, thrown `message` text, `error.cause` and AggregateError
 * members.
 * @param {unknown} value - Failure text or error object.
 * @returns {boolean} True when the failure names a certificate problem.
 */
export function isCertificateFailure(value) {
  if (value === undefined || value === null) return false
  const parts = []
  const add = (item, depth = 0) => {
    if (item === undefined || item === null || depth > 3) return
    if (typeof item === 'string') {
      parts.push(item)
      return
    }
    if (typeof item === 'number' || typeof item === 'boolean') {
      parts.push(String(item))
      return
    }
    if (typeof item !== 'object') return
    if (item instanceof Error) {
      parts.push(item.name, item.message)
      if ('code' in item && item.code !== undefined) parts.push(String(item.code))
      if ('errors' in item && Array.isArray(item.errors)) {
        for (const nested of item.errors) add(nested, depth + 1)
      }
      add(item.cause, depth + 1)
      return
    }
    if ('message' in item) parts.push(String(item.message))
    if ('code' in item) parts.push(String(item.code))
    if ('stderr' in item) add(item.stderr, depth + 1)
    if ('detail' in item) add(item.detail, depth + 1)
    if ('cause' in item) add(item.cause, depth + 1)
    if ('errors' in item && Array.isArray(item.errors)) {
      for (const nested of item.errors) add(nested, depth + 1)
    }
  }
  add(value)
  const text = parts.join('\n')
  return CERTIFICATE_PATTERNS.some((pattern) => pattern.test(text))
}

/**
 * Short, actionable explanation shown next to a certificate failure. The page
 * translates this reason code; the detail remains available for diagnosis.
 */
export const CERTIFICATE_REASON = 'tls-certificate'
