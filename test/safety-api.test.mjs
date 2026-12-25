import test from 'node:test'
import assert from 'node:assert/strict'
import { createSafetyHandler } from '../api/_handlers/safety.mjs'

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
  blockResult = { status: 'blocked' },
  reportResult = { status: 'submitted', reportId: 'rep-1' },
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
      async blockUser(uid, targetUid) {
        calls.push(['blockUser', uid, targetUid])
        return blockResult
      },
      async reportUser(uid, targetUid, reason, details, matchId) {
        calls.push(['reportUser', uid, targetUid, reason, details, matchId])
        return reportResult
      },
    },
  })
}

function makeReq(overrides = {}) {
  return {
    method: 'POST',
    url: '/api/safety',
    headers: {
      authorization: 'Bearer valid-token',
      origin: 'https://app.example',
      host: 'app.example',
      'content-type': 'application/json',
    },
    body: { action: 'block', targetUid: 'user-2' },
    ...overrides,
  }
}

test('safety rejects non-POST, cross-site, missing token, and bad content-type', async () => {
  const handler = createSafetyHandler({ getService: makeService() })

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

  const typeRes = mockResponse()
  await handler(makeReq({
    headers: { ...makeReq().headers, 'content-type': 'text/plain' },
  }), typeRes)
  assert.equal(typeRes.statusCode, 415)
})

test('safety rejects self-targeting, invalid actions, and rate-limited requests', async () => {
  const handler = createSafetyHandler({ getService: makeService() })

  const selfRes = mockResponse()
  await handler(makeReq({ body: { action: 'block', targetUid: 'user-1' } }), selfRes)
  assert.equal(selfRes.statusCode, 400)

  const badActionRes = mockResponse()
  await handler(makeReq({ body: { action: 'mute', targetUid: 'user-2' } }), badActionRes)
  assert.equal(badActionRes.statusCode, 400)

  const limited = createSafetyHandler({ getService: makeService({ rateAllowed: false }) })
  const limitedRes = mockResponse()
  await limited(makeReq(), limitedRes)
  assert.equal(limitedRes.statusCode, 429)
})

test('safety blocks users and validates/submits reports', async () => {
  const calls = []
  const handler = createSafetyHandler({ getService: makeService({ calls }) })

  const blockRes = mockResponse()
  await handler(makeReq({ body: { action: 'block', targetUid: 'user-2' } }), blockRes)
  assert.equal(blockRes.statusCode, 200)
  assert.deepEqual(blockRes.body, { status: 'blocked' })
  assert.deepEqual(calls.at(-1), ['blockUser', 'user-1', 'user-2'])

  const badReasonRes = mockResponse()
  await handler(makeReq({
    body: { action: 'report', targetUid: 'user-2', reason: 'unknown' },
  }), badReasonRes)
  assert.equal(badReasonRes.statusCode, 400)

  const xssRes = mockResponse()
  await handler(makeReq({
    body: { action: 'report', targetUid: 'user-2', reason: 'spam', details: '<img src=x>' },
  }), xssRes)
  assert.equal(xssRes.statusCode, 400)

  const reportRes = mockResponse()
  await handler(makeReq({
    body: {
      action: 'report',
      targetUid: 'user-2',
      reason: 'harassment',
      details: '  Rude message  ',
      matchId: 'user-1_user-2',
    },
  }), reportRes)
  assert.equal(reportRes.statusCode, 201)
  assert.deepEqual(reportRes.body, { status: 'submitted', reportId: 'rep-1' })
  assert.deepEqual(calls.at(-1), ['reportUser', 'user-1', 'user-2', 'harassment', 'Rude message', 'user-1_user-2'])
})