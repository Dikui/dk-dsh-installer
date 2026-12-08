import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { runInNewContext } from 'node:vm'
import React from 'react'
import { act, create } from 'react-test-renderer'

// Exercise the real panel via its public slot, substituting the host services and HTTP API.
async function openPanel(t) {
  const suggestions = ['alpha', 'beta'].map((packageName) => ({
    packageName, spec: `file:${packageName}`, found: true, url: `https://example.com/${packageName}.git`,
  }))
  const requests = []
  let panel
  const ctx = {
    effect: (run, label) => { if (label.endsWith('main panel')) run() },
    slots: { inject: (_, run) => run(), register: (_, render) => { panel = render } },
    locale: { register() {}, bind: () => () => undefined },
  }
  const fetch = async (url, options) => {
    switch (url.split('/').pop()) {
      case 'list': return Response.json({ ok: true, repos: [], settings: {} })
      case 'scan': return Response.json({ ok: true, suggestions })
      case 'register': {
        const { promise, resolve } = Promise.withResolvers()
        requests.push({ url: JSON.parse(options.body).url, respond: (body) => resolve(Response.json(body)) })
        return promise
      }
      default: throw new Error(`Unexpected route: ${url}`)
    }
  }
  runInNewContext(await readFile(new URL('../client.js', import.meta.url), 'utf8'), {
    window: { __ModuleLoader__: { load: ({ factory }) => factory(() => React).apply(ctx) } },
    fetch, setTimeout, clearTimeout,
  })
  let view
  await act(async () => { view = create(panel()) })
  t.after(() => act(() => view.unmount()))
  const buttons = () => view.root.findAllByType('button')
  const button = (text) => buttons().find((node) => node.children.includes(text))
  const rows = () => view.root.findAllByProps({ className: 'dki-suggestion' })
  const rowButton = (i) => rows()[i].findByType('button')
  const formButton = () => view.root.findByProps({ type: 'submit' })
  const urlInput = () => view.root.findByType('form').findAllByType('input')[0]

  await act(async () => button('Register a repository').props.onClick())
  await act(async () => urlInput().props.onChange({ target: { value: 'draft' } }))
  await act(async () => button('Scan installed plugins').props.onClick())
  return { view, suggestions, requests, rows, rowButton, formButton, urlInput }
}

// Small regression: one Register click used to mark every scan result as registering.
test('registration feedback stays with the selected scan result', async (t) => {
  const { suggestions, requests, rows, rowButton, formButton, urlInput } = await openPanel(t)
  const otherLabel = rowButton(0).children.join('')
  await act(async () => rowButton(1).props.onClick())
  assert.deepEqual(requests.map((request) => request.url), [suggestions[1].url])
  assert.deepEqual(rowButton(1).children, ['Registering…'])
  assert.equal(rowButton(1).props.disabled, true)
  assert.deepEqual(rowButton(0).children, [otherLabel])
  assert.deepEqual(formButton().children, ['Register'])

  await act(async () => requests[0].respond({ ok: true, repo: { packageName: 'beta' } }))
  assert.equal(rows().length, 1)
  assert.ok(rows()[0].findByProps({ className: 'dki-suggestion-title' }).children.includes('alpha'))
  assert.equal(rowButton(0).props.disabled, false)
  assert.equal(urlInput().props.value, 'draft')
})

// Small regression: manual registration must not set any scan result to registering.
test('manual registration can be retried without discarding scan results', async (t) => {
  const { view, requests, rows, rowButton, formButton, urlInput } = await openPanel(t)
  const submit = () => view.root.findByType('form').props.onSubmit({ preventDefault() {} })
  const labels = () => rows().map((_, i) => rowButton(i).children.join(''))
  const initialLabels = labels()
  await act(async () => submit())
  assert.deepEqual(formButton().children, ['Registering…'])
  assert.deepEqual(labels(), initialLabels)
  await act(async () => requests[0].respond({ ok: false, reason: 'timeout' }))
  assert.equal(formButton().props.disabled, false)
  assert.equal(urlInput().props.value, 'draft')
  assert.deepEqual(labels(), initialLabels)
  await act(async () => submit())
  await act(async () => requests[1].respond({ ok: true, repo: { packageName: 'alpha' } }))
  assert.equal(view.root.findAllByType('form').length, 0)
  assert.equal(rows().length, 1)
  assert.ok(rows()[0].findByProps({ className: 'dki-suggestion-title' }).children.includes('beta'))
})
