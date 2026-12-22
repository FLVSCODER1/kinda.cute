import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { blankProfile, clearProfile, clearPhotos, lookup } from '../public/editor.mjs'
import endpoint from '../api/interest-matches.mjs'

function draft() {
  return {
    ...blankProfile(),
    name: 'Sample',
    bio: 'Text',
    photos: ['one', 'two'],
    current: 1,
    checkedCover: 'one',
    approved: ['one', 'two'],
    loading: true,
    batch: new AbortController(),
    online: true,
    tags: [{ label: 'Drawing', matches: [[1, 1]], request: new AbortController() }],
    answers: ['Example'],
    explanation: 'Sample',
    goals: ['Example'],
  }
}

test('photo removal cancels processing and removes cover and approved copies only', () => {
  const person = draft()
  const { batch, tags } = person
  clearPhotos(person)
  assert.equal(batch.signal.aborted, true)
  assert.deepEqual(person.photos, [])
  assert.deepEqual(person.approved, [])
  assert.equal(person.checkedCover, null)
  assert.equal(person.current, 0)
  assert.equal(person.loading, false)
  assert.equal(person.name, 'Sample')
  assert.equal(person.tags, tags)
  assert.equal(tags[0].request.signal.aborted, false)
})

test('clearing a profile also aborts pending work and drops all draft fields', () => {
  const person = draft()
  const { batch, tags } = person
  const request = tags[0].request
  clearProfile(person)
  assert.equal(batch.signal.aborted, true)
  assert.equal(request.signal.aborted, true)
  assert.deepEqual(tags[0].matches, [])
  assert.deepEqual(person, blankProfile())
  assert.equal(person.online, false)
})

test('late interest responses after deletion cannot restore private results', async (t) => {
  const person = draft()
  const tag = person.tags[0]
  const late = Promise.withResolvers()
  const request = t.mock.method(globalThis, 'fetch', () => late.promise)
  const pending = lookup(tag)
  const [url, options] = request.mock.calls[0].arguments
  assert.equal(url, '/api/interest-matches')
  assert.equal(options.body, '"Drawing"')
  assert.equal(options.credentials, 'omit')
  assert.equal(options.redirect, 'error')
  assert.equal(options.cache, 'no-store')
  clearProfile(person)
  assert.equal(options.signal.aborted, true)
  late.resolve(Response.json([[2, 0]]))
  await pending
  assert.deepEqual(tag.matches, [])
  assert.equal(tag.status, 'local')
})

function call(headers = {}, method = 'POST', query = '') {
  return endpoint.fetch(
    new Request('https://demo.invalid/api/interest-matches' + query, {
      method,
      headers: { 'Content-Type': 'application/json', ...headers },
      body: method === 'POST' ? '"drawing"' : undefined,
    }),
  )
}

test('browser lookups must be same-origin, including same-site subdomains', async () => {
  for (const headers of [
    { Origin: 'https://other.demo.invalid' },
    { Origin: 'null' },
    { 'Sec-Fetch-Site': 'same-site' },
    { Origin: 'https://demo.invalid', 'Sec-Fetch-Site': 'cross-site' },
  ]) {
    const response = await call(headers)
    assert.equal(response.status, 403)
    assert.equal(await response.json(), null)
  }
  assert.equal((await call({ Origin: 'https://demo.invalid', 'Sec-Fetch-Site': 'same-origin' })).status, 200)
})

test('API disallows query input and prevents caching on errors as well as success', async () => {
  for (const [response, status] of [
    [await call(), 200],
    [await call({}, 'GET'), 405],
    [await call({}, 'POST', '?q=fixture'), 400],
    [await call({ Origin: 'null' }), 403],
  ]) {
    assert.equal(response.status, status)
    assert.equal(response.headers.get('Cache-Control'), 'no-store')
    assert.equal(response.headers.get('Cross-Origin-Resource-Policy'), 'same-origin')
    assert.equal(response.headers.get('X-Content-Type-Options'), 'nosniff')
    if (status === 405) assert.equal(response.headers.get('Allow'), 'POST')
  }
})

test('site policy limits scripts, frames, requests, permissions and referrer disclosure', async () => {
  const config = JSON.parse(await readFile(new URL('../vercel.json', import.meta.url), 'utf8'))
  const rules = config.headers.find((row) => row.source === '/(.*)').headers
  const values = Object.fromEntries(rules.map(({ key, value }) => [key, value]))
  const csp = values['Content-Security-Policy'].split('; ')
  for (const item of [
    "script-src 'self'",
    "frame-ancestors 'none'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ])
    assert.ok(csp.includes(item))
  assert.equal(values['Referrer-Policy'], 'no-referrer')
  assert.equal(values['Permissions-Policy'], 'camera=(self), microphone=(), geolocation=()')
})
