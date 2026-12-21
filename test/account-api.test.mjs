import test from 'node:test'
import assert from 'node:assert/strict'
import { createAccountHandler } from '../api/account.mjs'
import { consumeSignupRateLimit } from '../server/account-rate-limit.mjs'

const handler = createAccountHandler({
  getRateLimitStore: () => ({ consumeRateLimit: async () => true }),
  getRateLimitSecret: () => 'synthetic-rate-limit-key',
  fetchRequest: (...args) => globalThis.fetch(...args),
})

async function request({ method = 'POST', headers = {}, body, using = handler } = {}) {
  const res = {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(name, value) {
      this.headers[name] = value
    },
    status(code) {
      this.statusCode = code
      return this
    },
    json(value) {
      this.body = value
    },
  }
  await using({ method, headers, body }, res)
  return res
}

test('account creation rejects unsupported methods and cross-site requests', async () => {
  const method = await request({ method: 'GET' })
  assert.equal(method.statusCode, 405)

  const origin = await request({
    headers: {
      origin: 'https://attacker.example',
      host: 'app.example',
      'sec-fetch-site': 'cross-site',
    },
  })
  assert.equal(origin.statusCode, 403)
})

test('account creation validates JSON, student domain, and password', async () => {
  for (const body of [
    { email: 'student@gmail.com', password: 'long-password' },
    { email: 'student@student.allenisd.org', password: 'short' },
  ]) {
    const response = await request({
      headers: { 'content-type': 'application/json' },
      body,
    })
    assert.equal(response.statusCode, 400)
  }

  const wrongType = await request({ headers: { 'content-type': 'text/plain' }, body: {} })
  assert.equal(wrongType.statusCode, 415)
})

test('account creation caps declared and actual request body size', async () => {
  const declared = await request({
    headers: { 'content-type': 'application/json', 'content-length': '4097' },
    body: {},
  })
  assert.equal(declared.statusCode, 413)

  const actual = await request({
    headers: { 'content-type': 'application/json' },
    body: { email: 'x'.repeat(4100), password: '' },
  })
  assert.equal(actual.statusCode, 413)
})

test('signup rate limiting stores a keyed email identifier and uses a one-hour window', async () => {
  const calls = []
  const store = {
    async consumeRateLimit(...args) {
      calls.push(args)
      return true
    },
  }

  await consumeSignupRateLimit(store, ' Student@Student.AllenISD.org ', 'test-secret', 1234)
  await consumeSignupRateLimit(store, 'student@student.allenisd.org', 'test-secret', 5678)

  assert.equal(calls.length, 2)
  assert.equal(calls[0][0], calls[1][0])
  assert.match(calls[0][0], /^signup-[a-f0-9]{64}$/u)
  assert.equal(calls[0][1], 1234)
  assert.equal(calls[0][2], 3)
  assert.equal(calls[0][3], 60 * 60 * 1000)
})

test('account creation rejects signup attempts over the distributed limit', async t => {
  const originalKey = process.env.FIREBASE_WEB_API_KEY
  t.after(() => {
    if (originalKey === undefined) delete process.env.FIREBASE_WEB_API_KEY
    else process.env.FIREBASE_WEB_API_KEY = originalKey
  })

  process.env.FIREBASE_WEB_API_KEY = 'synthetic-key'
  let fetchCalled = false
  const limitedHandler = createAccountHandler({
    getRateLimitStore: () => ({ consumeRateLimit: async () => false }),
    getRateLimitSecret: () => 'synthetic-rate-limit-key',
    fetchRequest: async () => {
      fetchCalled = true
      throw new Error('Firebase must not be called for a limited request.')
    },
  })

  const response = await request({
    headers: { 'content-type': 'application/json' },
    body: { email: 'student@student.allenisd.org', password: 'secure-password' },
    using: limitedHandler,
  })
  assert.equal(response.statusCode, 429)
  assert.equal(fetchCalled, false)
})

test('account creation fails closed and logs when the signup limiter is unavailable', async t => {
  const originalKey = process.env.FIREBASE_WEB_API_KEY
  const originalError = console.error
  t.after(() => {
    if (originalKey === undefined) delete process.env.FIREBASE_WEB_API_KEY
    else process.env.FIREBASE_WEB_API_KEY = originalKey
    console.error = originalError
  })

  process.env.FIREBASE_WEB_API_KEY = 'synthetic-key'
  let fetchCalled = false
  let logged = false
  console.error = message => {
    logged = message === 'Signup rate-limit check failed.'
  }
  const unavailableHandler = createAccountHandler({
    getRateLimitStore: () => ({
      async consumeRateLimit() {
        throw new Error('synthetic Firestore outage')
      },
    }),
    getRateLimitSecret: () => 'synthetic-rate-limit-key',
    fetchRequest: async () => {
      fetchCalled = true
      throw new Error('Firebase must not be called when the limiter is unavailable.')
    },
  })

  const response = await request({
    headers: { 'content-type': 'application/json' },
    body: { email: 'student@student.allenisd.org', password: 'secure-password' },
    using: unavailableHandler,
  })
  assert.equal(response.statusCode, 503)
  assert.equal(fetchCalled, false)
  assert.equal(logged, true)
})

test('account creation sends verification email without returning an auth token', async t => {
  const originalKey = process.env.FIREBASE_WEB_API_KEY
  const originalFetch = globalThis.fetch
  t.after(() => {
    if (originalKey === undefined) delete process.env.FIREBASE_WEB_API_KEY
    else process.env.FIREBASE_WEB_API_KEY = originalKey
    globalThis.fetch = originalFetch
  })

  process.env.FIREBASE_WEB_API_KEY = 'synthetic-key'
  const calls = []
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options })
    if (url.includes('accounts:signUp')) {
      return { ok: true, async json() { return { idToken: 'synthetic-id-token' } } }
    }
    return { ok: true }
  }

  const response = await request({
    headers: { 'content-type': 'application/json' },
    body: { email: 'student@student.allenisd.org', password: 'secure-password' },
  })
  assert.equal(response.statusCode, 201)
  assert.deepEqual(response.body, { verificationEmailSent: true })
  assert.equal(calls.length, 2)
  assert.match(calls[1].url, /accounts:sendOobCode/)
  assert.equal(JSON.parse(calls[1].options.body).requestType, 'VERIFY_EMAIL')
})

test('account creation removes the new account if verification delivery fails', async t => {
  const originalKey = process.env.FIREBASE_WEB_API_KEY
  const originalFetch = globalThis.fetch
  t.after(() => {
    if (originalKey === undefined) delete process.env.FIREBASE_WEB_API_KEY
    else process.env.FIREBASE_WEB_API_KEY = originalKey
    globalThis.fetch = originalFetch
  })

  process.env.FIREBASE_WEB_API_KEY = 'synthetic-key'
  const calls = []
  globalThis.fetch = async url => {
    calls.push(url)
    if (url.includes('accounts:signUp')) {
      return { ok: true, async json() { return { idToken: 'synthetic-id-token' } } }
    }
    if (url.includes('accounts:sendOobCode')) return { ok: false }
    return { ok: true }
  }

  const response = await request({
    headers: { 'content-type': 'application/json' },
    body: { email: 'student@student.allenisd.org', password: 'secure-password' },
  })
  assert.equal(response.statusCode, 502)
  assert.match(response.body.error, /No account was created/)
  assert.match(calls[1], /accounts:sendOobCode/)
  assert.match(calls[2], /accounts:delete/)
})

test('account creation reports when failed email delivery cannot be rolled back', async t => {
  const originalKey = process.env.FIREBASE_WEB_API_KEY
  const originalFetch = globalThis.fetch
  const originalError = console.error
  t.after(() => {
    if (originalKey === undefined) delete process.env.FIREBASE_WEB_API_KEY
    else process.env.FIREBASE_WEB_API_KEY = originalKey
    globalThis.fetch = originalFetch
    console.error = originalError
  })

  process.env.FIREBASE_WEB_API_KEY = 'synthetic-key'
  console.error = () => {}
  globalThis.fetch = async url => {
    if (url.includes('accounts:signUp')) {
      return { ok: true, async json() { return { idToken: 'synthetic-id-token' } } }
    }
    return { ok: false }
  }

  const response = await request({
    headers: { 'content-type': 'application/json' },
    body: { email: 'student@student.allenisd.org', password: 'secure-password' },
  })
  assert.equal(response.statusCode, 503)
  assert.match(response.body.error, /account may exist/i)
})
