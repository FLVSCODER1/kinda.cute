import test from 'node:test'
import assert from 'node:assert/strict'
import { createInteractionsHandler } from '../api/_handlers/interactions.mjs'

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
  matches = [{ matchId: 'user-1_user-2', peerUid: 'user-2' }],
  recordResult = { status: 'recorded', matched: true, matchId: 'user-1_user-2' },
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
      async listMatches(uid) {
        calls.push(['listMatches', uid])
        return matches
      },
      async recordInteraction(uid, targetUid, action) {
        calls.push(['recordInteraction', uid, targetUid, action])
        return recordResult
      },
    },
  })
}

function makeReq(overrides = {}) {
  return {
    method: 'GET',
    url: '/api/interactions',
    headers: {
      authorization: 'Bearer valid-token',
      origin: 'https://app.example',
      host: 'app.example',
    },
    ...overrides,
  }
}

test('interactions rejects invalid methods, cross-site requests, and missing tokens', async () => {
  const handler = createInteractionsHandler({ getService: makeService() })

  const delRes = mockResponse()
  await handler(makeReq({ method: 'DELETE' }), delRes)
  assert.equal(delRes.statusCode, 405)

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

test('interactions GET lists active matches', async () => {
  const calls = []
  const handler = createInteractionsHandler({ getService: makeService({ calls }) })

  const okRes = mockResponse()
  await handler(makeReq(), okRes)
  assert.equal(okRes.statusCode, 200)
  assert.deepEqual(okRes.body, {
    matches: [{ matchId: 'user-1_user-2', peerUid: 'user-2' }],
  })
  assert.equal(okRes.headers['Cache-Control'], 'no-store')
  assert.deepEqual(calls.at(-1), ['listMatches', 'user-1'])
})

test('interactions POST validates input, prevents self-interaction, and records likes/passes', async () => {
  const calls = []
  const handler = createInteractionsHandler({ getService: makeService({ calls }) })
  const postHeaders = { ...makeReq().headers, 'content-type': 'application/json' }

  const typeRes = mockResponse()
  await handler(makeReq({
    method: 'POST',
    headers: { ...makeReq().headers, 'content-type': 'text/plain' },
    body: { targetUid: 'user-2', action: 'like' },
  }), typeRes)
  assert.equal(typeRes.statusCode, 415)

  const selfRes = mockResponse()
  await handler(makeReq({
    method: 'POST',
    headers: postHeaders,
    body: { targetUid: 'user-1', action: 'like' },
  }), selfRes)
  assert.equal(selfRes.statusCode, 400)

  const badActionRes = mockResponse()
  await handler(makeReq({
    method: 'POST',
    headers: postHeaders,
    body: { targetUid: 'user-2', action: 'superlike' },
  }), badActionRes)
  assert.equal(badActionRes.statusCode, 400)

  const okRes = mockResponse()
  await handler(makeReq({
    method: 'POST',
    headers: postHeaders,
    body: { targetUid: '  user-2  ', action: 'like' },
  }), okRes)
  assert.equal(okRes.statusCode, 201)
  assert.deepEqual(okRes.body, {
    status: 'recorded',
    matched: true,
    matchId: 'user-1_user-2',
  })
  assert.deepEqual(calls.at(-1), ['recordInteraction', 'user-1', 'user-2', 'like'])
})

test('interactions maps store statuses and enforces email and rate limit', async () => {
  const nonStudent = createInteractionsHandler({
    getService: makeService({ email: 'alex@gmail.com' }),
  })
  const nonStudentRes = mockResponse()
  await nonStudent(makeReq(), nonStudentRes)
  assert.equal(nonStudentRes.statusCode, 403)

  const limited = createInteractionsHandler({
    getService: makeService({ rateAllowed: false }),
  })
  const limitedRes = mockResponse()
  await limited(makeReq(), limitedRes)
  assert.equal(limitedRes.statusCode, 429)

  const postHeaders = { ...makeReq().headers, 'content-type': 'application/json' }
  for (const [status, expectedCode] of [
    ['not_found', 404],
    ['blocked', 403],
    ['already_recorded', 200],
  ]) {
    const handler = createInteractionsHandler({
      getService: makeService({
        recordResult: { status, matched: false, matchId: null },
      }),
    })
    const res = mockResponse()
    await handler(makeReq({
      method: 'POST',
      headers: postHeaders,
      body: { targetUid: 'user-2', action: 'pass' },
    }), res)
    assert.equal(res.statusCode, expectedCode)
  }
})