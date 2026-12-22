import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  TrackingError,
  downloadTrackingBlobs,
  readTrackingTree,
  resolveTrackingBranch,
} from '../src/tracking.js'

const REPOSITORY = 'acme/dk-dsh-demo'

function blobOf(text) {
  const content = String(text)
  return {
    sha: createHash('sha1').update(`blob ${Buffer.byteLength(content)}\0`).update(content).digest('hex'),
    content,
    size: Buffer.byteLength(content),
  }
}

/** A small tree with distinct blobs; each entry knows its own content. */
function entriesOf(count, { size = 48 } = {}) {
  const entries = Array.from({ length: count }, (_, index) => {
    const blob = blobOf(`file ${index} ${'x'.repeat(size)}`)
    return { path: `lib/file-${index}.js`, mode: '100644', sha: blob.sha, size: blob.size, content: blob.content }
  })
  return entries
}

function blobResponse(entry) {
  return Response.json({
    sha: entry.sha,
    size: entry.size,
    encoding: 'base64',
    content: Buffer.from(entry.content).toString('base64'),
  })
}

const blobUrl = (sha) => `https://api.github.com/repos/${REPOSITORY}/git/blobs/${sha}`

/**
 * A fetch stand-in that reports how it was called and honours `init.signal`
 * the way real fetch does, unless a test overrides `fetch` to ignore it.
 */
function fakeFetch({ respond } = {}) {
  const requests = []
  const fetch = async (url, init = {}) => {
    requests.push({ url, init })
    const signal = init.signal
    if (signal?.aborted) throw signal.reason ?? new DOMException('This operation was aborted', 'AbortError')
    const response = await respond(url, init)
    if (response instanceof Response) {
      if (signal === undefined) return response
      // Make body reads reject on abort, as undici does.
      const originalText = response.text.bind(response)
      const race = (promise) => new Promise((resolve, reject) => {
        const onAbort = () => reject(signal.reason ?? new DOMException('This operation was aborted', 'AbortError'))
        if (signal.aborted) return onAbort()
        signal.addEventListener('abort', onAbort, { once: true })
        promise.then((value) => { signal.removeEventListener('abort', onAbort); resolve(value) },
          (error) => { signal.removeEventListener('abort', onAbort); reject(error) })
      })
      return {
        ok: response.ok,
        status: response.status,
        headers: response.headers,
        body: {
          cancel: async () => { try { await response.body?.cancel?.() } catch {} },
        },
        text: () => race(originalText()),
      }
    }
    return response
  }
  return { fetch, requests }
}

/** A Response whose body never completes unless its signal aborts it. */
function stalledResponse(signal) {
  const body = new ReadableStream({
    start(controller) {
      signal.addEventListener('abort', () => controller.error(signal.reason), { once: true })
    },
  })
  return new Response(body, { status: 200, headers: { 'content-type': 'application/json' } })
}

async function blobDir(t) {
  const dir = await mkdtemp(join(tmpdir(), 'dki-download-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return dir
}

test('a 200 response whose body stalls fails with the per-request timeout instead of hanging', async (t) => {
  const { fetch, requests } = fakeFetch({
    respond: (url, init) => url.includes('/git/blobs/')
      ? new Response(new ReadableStream({
        start(controller) {
          init.signal.addEventListener('abort', () => controller.error(init.signal.reason), { once: true })
        },
      }), { status: 200 })
      : Response.json({ truncated: false, tree: [] }),
  })
  const entries = entriesOf(1)
  const started = Date.now()
  await assert.rejects(
    downloadTrackingBlobs(fetch, REPOSITORY, entries, await blobDir(t), 40),
    (error) => {
      assert.ok(error instanceof TrackingError)
      assert.equal(error.code, 'tracking-timeout')
      assert.match(error.detail, /timed out/)
      return true
    },
  )
  assert.ok(Date.now() - started < 2000, 'the body deadline must fire promptly')
  assert.equal(requests.length, 1)
  assert.ok(requests[0].init.signal instanceof AbortSignal)
})

test('a timeout while waiting for response headers is reported as a timeout too', async () => {
  const { fetch } = fakeFetch({
    respond: (url, init) => new Promise((resolve, reject) => {
      init.signal.addEventListener('abort', () => reject(init.signal.reason), { once: true })
    }),
  })
  await assert.rejects(
    resolveTrackingBranch(fetch, REPOSITORY, 'main', 30),
    (error) => error instanceof TrackingError && error.code === 'tracking-timeout',
  )
})

test('cancellation aborts the signal passed to fetch and surfaces the caller reason', async (t) => {
  const controller = new AbortController()
  const reason = new Error('install cancelled by the user')
  const { fetch, requests } = fakeFetch({
    respond: (url, init) => new Response(new ReadableStream({
      start(stream) {
        init.signal.addEventListener('abort', () => stream.error(init.signal.reason), { once: true })
      },
    }), { status: 200 }),
  })
  const pending = downloadTrackingBlobs(
    fetch, REPOSITORY, entriesOf(2), await blobDir(t), 60_000, { signal: controller.signal, concurrency: 1 },
  )
  setTimeout(() => controller.abort(reason), 10)
  await assert.rejects(pending, (error) => error === reason)
  assert.equal(requests.length, 1, 'no further request starts after cancellation')
  assert.equal(requests[0].init.signal.aborted, true)
})

test('cancellation does not wait for a fetch implementation that ignores the signal', async (t) => {
  const controller = new AbortController()
  const { fetch } = fakeFetch({
    respond: () => new Promise(() => {}), // never settles and ignores init.signal
  })
  const started = Date.now()
  const pending = downloadTrackingBlobs(
    fetch, REPOSITORY, entriesOf(1), await blobDir(t), 60_000, { signal: controller.signal, concurrency: 1 },
  )
  setTimeout(() => controller.abort(), 10)
  await assert.rejects(pending, (error) => error instanceof Error && error.name === 'AbortError')
  assert.ok(Date.now() - started < 2000, 'cancellation must not wait for a stalled transport')
})

test('a pre-aborted signal makes no request and fails immediately', async (t) => {
  const controller = new AbortController()
  controller.abort(new Error('already cancelled'))
  const { fetch, requests } = fakeFetch({ respond: () => Response.json({}) })
  await assert.rejects(
    downloadTrackingBlobs(fetch, REPOSITORY, entriesOf(2), await blobDir(t), 1000, { signal: controller.signal, concurrency: 1 }),
    /already cancelled/,
  )
  assert.equal(requests.length, 0)
})

test('progress reports verified bytes monotonically and finishes at total, including cached blobs', async (t) => {
  const entries = entriesOf(5)
  const cache = await blobDir(t)
  const total = entries.reduce((sum, entry) => sum + entry.size, 0)
  const { fetch } = fakeFetch({
    respond: (url) => blobResponse(entries.find((entry) => blobUrl(entry.sha) === url)),
  })
  // First pass fills the cache; progress must reach the full total.
  const first = []
  await downloadTrackingBlobs(fetch, REPOSITORY, entries, cache, 5000, { onProgress: (done, value) => first.push([done, value]) })
  assert.equal(first.at(-1)[0], total)
  for (const [, value] of first) assert.equal(value, total)
  for (let i = 1; i < first.length; i += 1) assert.ok(first[i][0] >= first[i - 1][0], 'done must not go backwards')

  // Second pass is served entirely from cache: progress still reaches total.
  const second = []
  await downloadTrackingBlobs(fetch, REPOSITORY, entries, cache, 5000, { onProgress: (done, value) => second.push([done, value]) })
  assert.equal(second.at(-1)[0], total)
  assert.ok(second.length >= 2, 'a report is emitted before and after cache verification')
})

test('a non-retryable failure stops scheduling new blobs and keeps those already in flight', async (t) => {
  const entries = entriesOf(8, { size: 32 })
  const failing = entries[0]
  const cache = await blobDir(t)
  const started = Promise.withResolvers()
  let count = 0
  const { fetch, requests } = fakeFetch({
    respond: async (url) => {
      if (++count === 3) started.resolve()
      await started.promise
      if (url === blobUrl(failing.sha)) {
        return new Response(JSON.stringify({ message: 'forbidden' }), {
          status: 403,
          headers: { 'content-type': 'application/json' },
        })
      }
      await new Promise(resolve => setImmediate(resolve))
      return blobResponse(entries.find((entry) => blobUrl(entry.sha) === url))
    },
  })
  await assert.rejects(
    downloadTrackingBlobs(fetch, REPOSITORY, entries, cache, 5000, { concurrency: 3 }),
    (error) => error instanceof TrackingError && error.code === 'tracking-http',
  )
  // The three workers had requests in flight; no new entry was scheduled once
  // the failure landed, and the in-flight requests settled and kept their
  // verified blobs.
  const requested = requests.map((request) => request.url)
  assert.deepEqual(requested.sort(), entries.slice(0, 3).map(entry => blobUrl(entry.sha)).sort())
  assert.equal((await readdir(cache)).length, 2)
})

test('a rate limit stops scheduling new blobs', async (t) => {
  const entries = entriesOf(6)
  const { fetch, requests } = fakeFetch({
    respond: async () => {
      await new Promise((resolve) => setTimeout(resolve, 10))
      return Response.json({ message: 'API rate limit exceeded' }, {
        status: 403,
        headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1700000000' },
      })
    },
  })
  await assert.rejects(
    downloadTrackingBlobs(fetch, REPOSITORY, entries, await blobDir(t), 5000, { concurrency: 2 }),
    (error) => error.code === 'rate-limited',
  )
  assert.ok(requests.length <= 2, 'no new request starts after the quota is exhausted')
})

test('remote branch retries keep only the first network or timeout failure and run it alone', async (t) => {
  const entries = [
    ...entriesOf(1, { size: 56 }),
    ...entriesOf(1, { size: 84 }).map((entry, index) => ({ ...entry, path: `retry-${index}.js` })),
    ...entriesOf(1, { size: 112 }).map((entry, index) => ({ ...entry, path: `last-${index}.js` })),
  ]
  const failed = entries[1]
  const total = entries.reduce((sum, entry) => sum + entry.size, 0)
  const cache = await blobDir(t)
  let failOnce = true
  const events = []
  const { fetch, requests } = fakeFetch({
    respond: async (url) => {
      events.push(['start', url])
      if (url === blobUrl(failed.sha) && failOnce) {
        failOnce = false
        // A body that fails mid-read, after the response was accepted, is a
        // retryable network failure.
        return new Response(new ReadableStream({
          start(controller) {
            controller.enqueue(new TextEncoder().encode('{"content": "half'))
            setTimeout(() => controller.error(new TypeError('terminated')), 1)
          },
        }), { status: 200 })
      }
      await new Promise((resolve) => setTimeout(resolve, 2))
      const entry = entries.find((item) => blobUrl(item.sha) === url)
      events.push(['end', url])
      return blobResponse(entry)
    },
  })
  const progress = []
  await downloadTrackingBlobs(fetch, REPOSITORY, entries, cache, 5000, {
    retryNetwork: true,
    concurrency: 2,
    onProgress: (done, value) => progress.push([done, value]),
  })
  const calls = (entry) => requests.filter((request) => request.url === blobUrl(entry.sha))
  assert.equal(calls(entries[0]).length, 1)
  assert.equal(calls(failed).length, 2, 'the failed blob is retried once')
  assert.ok(calls(entries[2]).length <= 1, 'the retry does not fan out above the normal concurrency')
  const retryIndexes = events.map(([kind, url], index) => ({ kind, url, index }))
    .filter((item) => item.kind === 'start' && item.url === blobUrl(failed.sha))
  const retryStart = retryIndexes.at(-1).index
  assert.ok(retryStart > events.findIndex(([kind, url]) => kind === 'end' && url === blobUrl(entries[0].sha)),
    'the retry runs alone after the other in-flight blob settled')
  assert.equal(progress.at(-1)[0], total, 'progress includes the retried blob')
  assert.equal(progress.at(-1)[1], total)
  assert.equal((await readdir(cache)).length, 3)
})

test('the retry pass uses the original per-request timeout, not a multiple of it', async (t) => {
  const failed = entriesOf(1, { size: 40 })[0]
  const cache = await blobDir(t)
  let calls = 0
  const { fetch } = fakeFetch({
    respond: (url, init) => {
      calls += 1
      if (calls === 1) throw new TypeError('fetch failed')
      // The retry stalls in the body until the request timeout aborts it. A
      // second failure is not retried again in this pass.
      return new Response(new ReadableStream({
        start(controller) {
          init.signal.addEventListener('abort', () => controller.error(init.signal.reason), { once: true })
        },
      }), { status: 200 })
    },
  })
  const started = Date.now()
  await assert.rejects(
    downloadTrackingBlobs(fetch, REPOSITORY, [failed], cache, 40, { retryNetwork: true, concurrency: 1 }),
    (error) => error.code === 'tracking-timeout',
  )
  assert.ok(Date.now() - started < 1000, 'the retry must not get an extended deadline')
  assert.equal(calls, 2, 'the timed-out retry is not retried again')
})

test('tree reads time out while reading the body as well', async () => {
  const sha = 'a'.repeat(40)
  const { fetch } = fakeFetch({
    respond: (url, init) => url.includes('/git/trees/')
      ? stalledResponse(init.signal)
      : Response.json({}),
  })
  await assert.rejects(
    readTrackingTree(fetch, REPOSITORY, sha, 30),
    (error) => error instanceof TrackingError && error.code === 'tracking-timeout',
  )
})

test('a caller cancellation surfaces without wrapping and does not become a network error', async () => {
  const controller = new AbortController()
  const reason = Object.assign(new Error('job cancelled'), { code: 'job-cancelled' })
  const { fetch } = fakeFetch({
    respond: (url, init) => new Promise((resolve, reject) => {
      init.signal.addEventListener('abort', () => reject(new Error('transport saw abort')), { once: true })
    }),
  })
  const pending = readTrackingTree(fetch, REPOSITORY, 'a'.repeat(40), 60_000, { signal: controller.signal })
  setTimeout(() => controller.abort(reason), 5)
  await assert.rejects(pending, (error) => error === reason)
})
