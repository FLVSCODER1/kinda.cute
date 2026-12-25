import test from 'node:test'
import assert from 'node:assert/strict'
import { createMessagesHandler } from '../api/_handlers/messages.mjs'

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
  listResult = { status: 'ok', messages: [{ id: 'm1', senderUid: 'user-1', text: 'Hi' }] },
  sendResult = { status: 'sent', message: { id: 'm2', senderUid: 'user-1', text: 'Hello' } },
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
      async listMessages(uid, matchId) {
        calls.push(['listMessages', uid, matchId])
        return listResult
      },
      async sendMessage(uid, matchId, text) {
        calls.push(['sendMessage', uid, matchId, text])
        return sendResult
      },
    },
  })
}

function makeReq(overrides = {}) {
  return {
    method: 'GET',
    url: '/api/messages?matchId=user-1_user-2',
    headers: {
      authorization: 'Bearer valid-token',
      origin: 'https://app.example',
      host: 'app.example',
    },
    ...overrides,
  }
}

test('messages rejects invalid methods, cross-site requests, and missing tokens', async () => {
  const handler = createMessagesHandler({ getService: makeService() })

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

test('messages GET validates matchId, returns messages, and maps errors', async () => {
  const calls = []
  const handler = createMessagesHandler({ getService: makeService({ calls }) })

  const missingIdRes = mockResponse()
  await handler(makeReq({ url: '/api/messages' }), missingIdRes)
  assert.equal(missingIdRes.statusCode, 400)

  const okRes = mockResponse()
  await handler(makeReq(), okRes)
  assert.equal(okRes.statusCode, 200)
  assert.deepEqual(okRes.body, {
    messages: [{ id: 'm1', senderUid: 'user-1', text: 'Hi' }],
  })
  assert.deepEqual(calls.at(-1), ['listMessages', 'user-1', 'user-1_user-2'])

  for (const [status, expectedCode] of [
    ['not_found', 404],
    ['forbidden', 403],
    ['blocked', 403],
    ['unavailable', 409],
  ]) {
    const errHandler = createMessagesHandler({
      getService: makeService({ listResult: { status } }),
    })
    const res = mockResponse()
    await errHandler(makeReq(), res)
    assert.equal(res.statusCode, expectedCode)
  }
})

test('messages POST validates JSON body and sends cleanly', async () => {
  const calls = []
  const handler = createMessagesHandler({ getService: makeService({ calls }) })
  const postHeaders = { ...makeReq().headers, 'content-type': 'application/json' }

  const typeRes = mockResponse()
  await handler(makeReq({
    method: 'POST',
    headers: { ...makeReq().headers, 'content-type': 'text/plain' },
    body: { matchId: 'user-1_user-2', text: 'Hi' },
  }), typeRes)
  assert.equal(typeRes.statusCode, 415)

  const emptyTextRes = mockResponse()
  await handler(makeReq({
    method: 'POST',
    headers: postHeaders,
    body: { matchId: 'user-1_user-2', text: '   ' },
  }), emptyTextRes)
  assert.equal(emptyTextRes.statusCode, 400)

  const angleRes = mockResponse()
  await handler(makeReq({
    method: 'POST',
    headers: postHeaders,
    body: { matchId: 'user-1_user-2', text: '<script>' },
  }), angleRes)
  assert.equal(angleRes.statusCode, 400)

  const okRes = mockResponse()
  await handler(makeReq({
    method: 'POST',
    headers: postHeaders,
    body: { matchId: 'user-1_user-2', text: '  Hello  ' },
  }), okRes)
  assert.equal(okRes.statusCode, 201)
  assert.deepEqual(okRes.body, {
    message: { id: 'm2', senderUid: 'user-1', text: 'Hello' },
  })
  assert.deepEqual(calls.at(-1), ['sendMessage', 'user-1', 'user-1_user-2', 'Hello'])
})

test('messages enforces student email and rate limiting', async () => {
  const nonStudent = createMessagesHandler({
    getService: makeService({ email: 'alex@gmail.com' }),
  })
  const nonStudentRes = mockResponse()
  await nonStudent(makeReq(), nonStudentRes)
  assert.equal(nonStudentRes.statusCode, 403)

  const limited = createMessagesHandler({
    getService: makeService({ rateAllowed: false }),
  })
  const limitedRes = mockResponse()
  await limited(makeReq(), limitedRes)
  assert.equal(limitedRes.statusCode, 429)
})