import test from 'node:test'
import assert from 'node:assert/strict'
import { createConversationsHandler } from '../api/_handlers/conversations.mjs'

function mockResponse() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(key, value) {
      this.headers[key] = value
    },
    status(code) {
      this.statusCode = code
      return this
    },
    json(payload) {
      this.body = payload
      return this
    },
  }
}

function makeService({
  email = 'alex@student.allenisd.org',
  emailVerified = true,
  disabled = false,
  rateAllowed = true,
  updateResult = { status: 'updated', action: 'mute' },
  calls = [],
} = {}) {
  return () => ({
    auth: {
      async verifyIdToken(token) {
        calls.push(['verify', token])
        if (token !== 'valid-token') throw new Error('Invalid token')
        return { uid: 'user-1', email, email_verified: emailVerified }
      },
      async getUser(uid) {
        calls.push(['getUser', uid])
        return { uid, email, emailVerified, disabled }
      },
    },
    store: {
      async consumeRateLimit(key) {
        calls.push(['limit', key])
        return rateAllowed
      },
      async updateConversation(uid, matchId, action) {
        calls.push(['update', uid, matchId, action])
        return updateResult
      },
    },
  })
}

function makeReq(overrides = {}) {
  return {
    method: 'POST',
    url: '/api/conversations',
    headers: {
      authorization: 'Bearer valid-token',
      origin: 'https://app.example',
      host: 'app.example',
      'content-type': 'application/json',
    },
    body: { matchId: 'user-1_user-2', action: 'mute' },
    ...overrides,
  }
}

test('conversations rejects non-POST, cross-site, and missing token', async () => {
  const handler = createConversationsHandler({ getService: makeService() })

  const getRes = mockResponse()
  await handler(makeReq({ method: 'GET' }), getRes)
  assert.equal(getRes.statusCode, 405)

  const corsRes = mockResponse()
  await handler(makeReq({
    headers: { ...makeReq().headers, origin: 'https://evil.example' },
  }), corsRes)
  assert.equal(corsRes.statusCode, 403)

  const authRes = mockResponse()
  await handler(makeReq({
    headers: { ...makeReq().headers, authorization: '' },
  }), authRes)
  assert.equal(authRes.statusCode, 401)
})

test('conversations validates content-type, matchId, and action', async () => {
  const handler = createConversationsHandler({ getService: makeService() })

  const typeRes = mockResponse()
  await handler(makeReq({
    headers: { ...makeReq().headers, 'content-type': 'text/plain' },
  }), typeRes)
  assert.equal(typeRes.statusCode, 415)

  const missingIdRes = mockResponse()
  await handler(makeReq({ body: { matchId: '   ', action: 'mute' } }), missingIdRes)
  assert.equal(missingIdRes.statusCode, 400)

  const badActionRes = mockResponse()
  await handler(makeReq({ body: { matchId: 'user-1_user-2', action: 'delete' } }), badActionRes)
  assert.equal(badActionRes.statusCode, 400)
})

test('conversations enforces student email, rate limit, and updates cleanly', async () => {
  const nonStudent = createConversationsHandler({
    getService: makeService({ email: 'alex@gmail.com' }),
  })
  const nonStudentRes = mockResponse()
  await nonStudent(makeReq(), nonStudentRes)
  assert.equal(nonStudentRes.statusCode, 403)

  const limited = createConversationsHandler({
    getService: makeService({ rateAllowed: false }),
  })
  const limitedRes = mockResponse()
  await limited(makeReq(), limitedRes)
  assert.equal(limitedRes.statusCode, 429)

  const calls = []
  const ok = createConversationsHandler({
    getService: makeService({
      calls,
      updateResult: { status: 'unmatched' },
    }),
  })
  const okRes = mockResponse()
  await ok(makeReq({ body: { matchId: 'user-1_user-2', action: 'unmatch' } }), okRes)
  assert.equal(okRes.statusCode, 200)
  assert.deepEqual(okRes.body, { status: 'unmatched' })
  assert.equal(okRes.headers['Cache-Control'], 'no-store')
  assert.deepEqual(calls.at(-1), ['update', 'user-1', 'user-1_user-2', 'unmatch'])
})

test('conversations maps store statuses to HTTP error codes', async () => {
  const cases = [
    ['not_found', 404],
    ['forbidden', 403],
    ['blocked', 403],
    ['unavailable', 409],
  ]

  for (const [status, expectedCode] of cases) {
    const handler = createConversationsHandler({
      getService: makeService({ updateResult: { status } }),
    })
    const res = mockResponse()
    await handler(makeReq(), res)
    assert.equal(res.statusCode, expectedCode)
  }
})