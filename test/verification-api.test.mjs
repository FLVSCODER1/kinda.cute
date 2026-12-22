import test from 'node:test'
import assert from 'node:assert/strict'
import { createVerificationChallengeHandler } from '../api/verification-challenge.mjs'
import { createVerificationHandler } from '../api/verification.mjs'
import { createVerificationReviewHandler } from '../api/verification-review.mjs'

function response() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(name, value) { this.headers[name] = value },
    status(code) { this.statusCode = code; return this },
    json(value) { this.body = value; return this },
    send(value) { this.body = value; return this },
  }
}

function request(handler, {
  method = 'POST',
  url,
  headers = {},
  body = {},
} = {}) {
  const res = response()
  return handler({
    method,
    url,
    headers: { host: 'app.example', 'content-type': 'application/json', ...headers },
    body,
  }, res).then(() => res)
}

test('challenge endpoint is authenticated, same-origin and does not cache one-time codes', async () => {
  let called = false
  const handler = createVerificationChallengeHandler({
    isProduction: () => true,
    getService: () => ({
      async createChallenge(token) {
        called = true
        assert.equal(token, 'valid-synthetic-token')
        return { challengeId: 'challenge', code: '123456', expiresAt: 1234 }
      },
    }),
  })
  const denied = await request(handler, {
    headers: { origin: 'https://other.example' },
  })
  assert.equal(denied.statusCode, 403)
  assert.equal(called, false)

  const noToken = await request(handler)
  assert.equal(noToken.statusCode, 401)
  const invalidBody = await request(handler, {
    headers: { authorization: 'Bearer valid-synthetic-token' },
    body: { code: 'guessed' },
  })
  assert.equal(invalidBody.statusCode, 400)

  const result = await request(handler, {
    headers: {
      authorization: 'Bearer valid-synthetic-token',
      origin: 'https://app.example',
    },
  })
  assert.equal(result.statusCode, 201)
  assert.deepEqual(result.body, { challengeId: 'challenge', code: '123456', expiresAt: 1234 })
  assert.equal(result.headers['Cache-Control'], 'no-store')
})

test('verification API limits oversized captures and returns only the account status', async () => {
  const calls = []
  const handler = createVerificationHandler({
    isProduction: () => true,
    getService: () => ({
      async status() { return { status: 'pending', submittedAt: 1234 } },
      async submit(_token, input) {
        calls.push(input)
        return { status: 'pending', submittedAt: 1234 }
      },
    }),
  })
  const headers = { authorization: 'Bearer valid-synthetic-token' }
  const oversized = await request(handler, {
    headers,
    body: { photo: 'x'.repeat(3 * 1024 * 1024), challengeId: 'large' },
  })
  assert.equal(oversized.statusCode, 413)
  assert.equal(calls.length, 0)

  const status = await request(handler, { method: 'GET', headers })
  assert.deepEqual(status.body, { verification: { status: 'pending', submittedAt: 1234 } })
  const submitted = await request(handler, {
    headers,
    body: { challengeId: 'one-time', photo: 'data:image/jpeg;base64,' + Buffer.alloc(2097152).toString('base64') },
  })
  assert.deepEqual(submitted.body, { status: 'pending', submittedAt: 1234 })
  assert.equal(calls.length, 1)
  assert.equal(submitted.headers['Cache-Control'], 'no-store')
})

test('review endpoint returns private images only through its authenticated no-store route', async () => {
  let requestedPhoto = ''
  const handler = createVerificationReviewHandler({
    isProduction: () => true,
    getService: () => ({
      async pending() { return [{ uid: 'student-uid', email: 'student@student.allenisd.org' }] },
      async pendingPhoto(_token, uid) {
        requestedPhoto = uid
        return Buffer.from([0xff, 0xd8, 0xff, 0xd9])
      },
      async decide() { return { status: 'approved', reviewedAt: 1234 } },
    }),
  })
  const noToken = await request(handler, { method: 'GET' })
  assert.equal(noToken.statusCode, 401)
  const headers = { authorization: 'Bearer reviewer-synthetic-token' }
  const queue = await request(handler, { method: 'GET', headers })
  assert.equal(queue.statusCode, 200)
  assert.deepEqual(queue.body.requests, [{ uid: 'student-uid', email: 'student@student.allenisd.org' }])

  const photo = await request(handler, {
    method: 'POST',
    headers,
    body: { action: 'photo', uid: 'student-uid' },
  })
  assert.equal(requestedPhoto, 'student-uid')
  assert.equal(photo.headers['Content-Type'], 'image/jpeg')
  assert.equal(photo.headers['Cache-Control'], 'no-store')
  assert.deepEqual(photo.body, Buffer.from([0xff, 0xd8, 0xff, 0xd9]))
})

test('verification APIs are disabled outside production before loading private services', async () => {
  const challenge = createVerificationChallengeHandler({
    isProduction: () => false,
    getService() { throw new Error('Private service must not load in Preview.') },
  })
  const review = createVerificationReviewHandler({
    isProduction: () => false,
    getService() { throw new Error('Private service must not load in Preview.') },
  })
  const hiddenChallenge = await request(challenge)
  const hiddenReview = await request(review, { method: 'GET' })
  assert.equal(hiddenChallenge.statusCode, 404)
  assert.equal(hiddenReview.statusCode, 404)
  assert.equal(hiddenChallenge.headers['Cache-Control'], 'no-store')
  assert.equal(hiddenReview.headers['Cache-Control'], 'no-store')
})
