import test from 'node:test'
import assert from 'node:assert/strict'
import { createSessionHandler } from '../api/session.mjs'
import { consumeSigninRateLimit } from '../server/account-rate-limit.mjs'

function createHandler({
  allowed = true,
  fetchRequest = async () => ({ ok: true, async json() { return {} } }),
  identity = {
    email: 'student@student.allenisd.org',
    claims: {},
    user: {},
  },
} = {}) {
  return createSessionHandler({
    getRateLimitStore: () => ({ consumeRateLimit: async () => allowed }),
    getRateLimitSecret: () => 'synthetic-rate-limit-key',
    fetchRequest,
    verifyIdentity: async () => identity,
    now: () => 1234,
  })
}

async function request(handler, { method = 'POST', headers = {}, body } = {}) {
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
  await handler({ method, headers, body }, res)
  return res
}

test('sign-in rejects unsupported methods, cross-site calls, and invalid input', async () => {
  const handler = createHandler()
  assert.equal((await request(handler, { method: 'GET' })).statusCode, 405)
  assert.equal((await request(handler, {
    headers: {
      origin: 'https://attacker.example',
      host: 'app.example',
      'sec-fetch-site': 'cross-site',
    },
  })).statusCode, 403)
  assert.equal((await request(handler, {
    headers: { 'content-type': 'text/plain' },
    body: {},
  })).statusCode, 415)
  assert.equal((await request(handler, {
    headers: { 'content-type': 'application/json' },
    body: { email: 'not-an-email', password: 'secure-password' },
  })).statusCode, 400)
})

test('sign-in rate limiting uses a keyed identifier and a 15-minute window', async () => {
  const calls = []
  await consumeSigninRateLimit({
    async consumeRateLimit(...args) {
      calls.push(args)
      return true
    },
  }, ' Student@Student.AllenISD.org ', 'test-secret', 1234)

  assert.match(calls[0][0], /^signin-[a-f0-9]{64}$/u)
  assert.equal(calls[0][1], 1234)
  assert.equal(calls[0][2], 10)
  assert.equal(calls[0][3], 15 * 60 * 1000)
})

test('sign-in rejects attempts over the distributed limit before contacting Firebase', async t => {
  const originalKey = process.env.FIREBASE_WEB_API_KEY
  t.after(() => {
    if (originalKey === undefined) delete process.env.FIREBASE_WEB_API_KEY
    else process.env.FIREBASE_WEB_API_KEY = originalKey
  })
  process.env.FIREBASE_WEB_API_KEY = 'synthetic-key'
  let fetchCalled = false
  const handler = createHandler({
    allowed: false,
    fetchRequest: async () => {
      fetchCalled = true
      throw new Error('Firebase must not be called for a limited request.')
    },
  })

  const response = await request(handler, {
    headers: { 'content-type': 'application/json' },
    body: { email: 'student@student.allenisd.org', password: 'secure-password' },
  })
  assert.equal(response.statusCode, 429)
  assert.equal(fetchCalled, false)
})

test('sign-in only returns an ID token after Firebase confirms the exact verified account', async t => {
  const originalKey = process.env.FIREBASE_WEB_API_KEY
  t.after(() => {
    if (originalKey === undefined) delete process.env.FIREBASE_WEB_API_KEY
    else process.env.FIREBASE_WEB_API_KEY = originalKey
  })
  process.env.FIREBASE_WEB_API_KEY = 'synthetic-key'
  const calls = []
  const handler = createHandler({
    fetchRequest: async (url, options) => {
      calls.push({ url, options })
      if (url.includes('accounts:lookup')) {
        return {
          ok: true,
          async json() {
            return {
              users: [{
                email: 'student@student.allenisd.org',
                emailVerified: true,
              }],
            }
          },
        }
      }
      return {
        ok: true,
        async json() {
          return {
            email: 'student@student.allenisd.org',
            idToken: 'synthetic-firebase-id-token',
            refreshToken: 'must-not-be-returned',
          }
        },
      }
    },
  })

  const response = await request(handler, {
    headers: { 'content-type': 'application/json' },
    body: { email: 'Student@Student.AllenISD.org', password: 'secure-password' },
  })
  assert.equal(response.statusCode, 200)
  assert.deepEqual(response.body, {
    email: 'student@student.allenisd.org',
    idToken: 'synthetic-firebase-id-token',
    role: 'student',
  })
  assert.match(calls[0].url, /accounts:signInWithPassword/)
  assert.deepEqual(JSON.parse(calls[0].options.body), {
    email: 'student@student.allenisd.org',
    password: 'secure-password',
    returnSecureToken: true,
  })

  test('sign-in allows only users with the current admin-provisioned reviewer claim outside the student domain', async t => {
    const originalKey = process.env.FIREBASE_WEB_API_KEY
    t.after(() => {
      if (originalKey === undefined) delete process.env.FIREBASE_WEB_API_KEY
      else process.env.FIREBASE_WEB_API_KEY = originalKey
    })
    process.env.FIREBASE_WEB_API_KEY = 'synthetic-key'
    const staffEmail = 'reviewer@school.example'
    const fetchRequest = async url => url.includes('accounts:lookup')
      ? { ok: true, async json() { return { users: [{ email: staffEmail, emailVerified: true }] } } }
      : { ok: true, async json() { return { idToken: 'synthetic-firebase-id-token' } } }

    const reviewer = createHandler({
      fetchRequest,
      identity: {
        email: staffEmail,
        claims: { verificationReviewer: true },
        user: { customClaims: { verificationReviewer: true } },
      },
    })
    const response = await request(reviewer, {
      headers: { 'content-type': 'application/json' },
      body: { email: staffEmail, password: 'secure-password' },
    })
    assert.equal(response.statusCode, 200)
    assert.equal(response.body.role, 'reviewer')

    const unclaimed = createHandler({ fetchRequest, identity: { email: staffEmail, claims: {}, user: {} } })
    const denied = await request(unclaimed, {
      headers: { 'content-type': 'application/json' },
      body: { email: staffEmail, password: 'secure-password' },
    })
    assert.equal(denied.statusCode, 403)
  })
  assert.match(calls[1].url, /accounts:lookup/)
  assert.deepEqual(JSON.parse(calls[1].options.body), {
    idToken: 'synthetic-firebase-id-token',
  })
  assert.equal(response.headers['Cache-Control'], 'no-store')
})

test('sign-in blocks unverified emails without exposing an ID token', async t => {
  const originalKey = process.env.FIREBASE_WEB_API_KEY
  t.after(() => {
    if (originalKey === undefined) delete process.env.FIREBASE_WEB_API_KEY
    else process.env.FIREBASE_WEB_API_KEY = originalKey
  })
  process.env.FIREBASE_WEB_API_KEY = 'synthetic-key'
  const handler = createHandler({
    fetchRequest: async url => url.includes('accounts:lookup')
      ? {
          ok: true,
          async json() {
            return {
              users: [{
                email: 'student@student.allenisd.org',
                emailVerified: false,
              }],
            }
          },
        }
      : {
          ok: true,
          async json() {
            return {
              email: 'student@student.allenisd.org',
              idToken: 'synthetic-firebase-id-token',
            }
          },
        },
  })

  const response = await request(handler, {
    headers: { 'content-type': 'application/json' },
    body: { email: 'student@student.allenisd.org', password: 'secure-password' },
  })
  assert.equal(response.statusCode, 403)
  assert.match(response.body.error, /verify your email/i)
  assert.equal(response.body.code, 'EMAIL_NOT_VERIFIED')
  assert.equal(response.body.idToken, undefined)
})

test('resend verifies credentials, limits delivery and never issues roles or tokens', async t => {
  const previous = process.env.FIREBASE_WEB_API_KEY
  t.after(() => {
    if (previous === undefined) delete process.env.FIREBASE_WEB_API_KEY
    else process.env.FIREBASE_WEB_API_KEY = previous
  })
  process.env.FIREBASE_WEB_API_KEY = 'fixture'
  for (const [scenario, status, sends] of [
    ['reviewer', 200, 1], ['student', 200, 1], ['wrong', 401, 0], ['verified', 200, 0],
    ['mismatch', 403, 0], ['limited', 429, 0], ['provider-failure', 503, 1],
  ]) {
    const email = scenario === 'student' ? 'example@student.allenisd.org' : 'staff@school.example'
    const idToken = 'synthetic-firebase-token-for-testing'
    const deliveries = []
    const handler = createSessionHandler({
      getRateLimitSecret: () => 'test-key',
      getRateLimitStore: () => ({
        async consumeRateLimit(key, now, count, windowMs) {
          if (key.startsWith('signin-')) return true
          assert.match(key, /^resend-[a-f0-9]{64}$/)
          assert.equal(count, 3)
          assert.equal(windowMs, 3600000)
          return scenario !== 'limited'
        },
      }),
      async fetchRequest(url, options) {
        if (url.includes('accounts:signInWithPassword')) {
          return Response.json({ idToken }, { status: scenario === 'wrong' ? 400 : 200 })
        }
        if (url.includes('accounts:lookup')) {
          return Response.json({ users: [{
            email: scenario === 'mismatch' ? 'other@example.org' : email,
            emailVerified: scenario === 'verified',
          }] })
        }
        deliveries.push([url, JSON.parse(options.body)])
        return Response.json({}, { status: scenario === 'provider-failure' ? 400 : 200 })
      },
    })
    const result = await request(handler, {
      headers: { 'content-type': 'application/json' },
      body: { email, password: 'fixture-password', action: 'resendVerification' },
    })
    assert.equal(result.statusCode, status, scenario)
    assert.equal(result.body.idToken, undefined)
    assert.equal(result.body.role, undefined)
    assert.equal(deliveries.length, sends)
    if (sends) {
      assert.match(deliveries[0][0], /accounts:sendOobCode/)
      assert.deepEqual(deliveries[0][1], { requestType: 'VERIFY_EMAIL', idToken })
    }
    if (status === 200) assert.deepEqual(result.body,
      scenario === 'verified' ? { alreadyVerified: true } : { verificationSent: true })
  }
})

test('sign-in errors do not reveal whether an email exists', async t => {
  const originalKey = process.env.FIREBASE_WEB_API_KEY
  t.after(() => {
    if (originalKey === undefined) delete process.env.FIREBASE_WEB_API_KEY
    else process.env.FIREBASE_WEB_API_KEY = originalKey
  })
  process.env.FIREBASE_WEB_API_KEY = 'synthetic-key'
  const handler = createHandler({
    fetchRequest: async () => ({
      ok: false,
      async json() {
        return { error: { message: 'EMAIL_NOT_FOUND' } }
      },
    }),
  })

  const response = await request(handler, {
    headers: { 'content-type': 'application/json' },
    body: { email: 'student@student.allenisd.org', password: 'secure-password' },
  })
  assert.equal(response.statusCode, 401)
  assert.equal(response.body.error, 'Email or password is incorrect.')
})

test('password recovery limits attempts and never returns account existence or reset links', async t => {
  const previous = process.env.FIREBASE_WEB_API_KEY
  t.after(() => {
    if (previous === undefined) delete process.env.FIREBASE_WEB_API_KEY
    else process.env.FIREBASE_WEB_API_KEY = previous
  })
  process.env.FIREBASE_WEB_API_KEY = 'fixture'
  const headers = { 'content-type': 'application/json' }
  const body = { action: 'recover', email: 'SAMPLE@student.allenisd.org' }
  let calls = 0
  for (const status of [200, 400, 429, 503]) {
    const handler = createHandler({ fetchRequest: async (url, input) => {
      calls++
      assert.match(url, /sendOobCode/)
      assert.deepEqual(JSON.parse(input.body), { requestType: 'PASSWORD_RESET', email: body.email.toLowerCase() })
      return { status }
    } })
    const result = await request(handler, { headers, body })
    assert.equal(result.statusCode, status === 503 ? 503 : 202)
    if (status !== 503) assert.deepEqual(result.body, { status: 'received' })
  }
  const deny = createHandler({ allowed: false, fetchRequest: () => calls++ })
  assert.equal((await request(deny, { headers, body })).statusCode, 202)
  assert.equal((await request(deny, { headers, body: { ...body, password: 'example' } })).statusCode, 400)
  assert.equal((await request(deny, { headers, body: { ...body, email: 'a@example.invalid' } })).statusCode, 400)
  assert.equal(calls, 4)
})
