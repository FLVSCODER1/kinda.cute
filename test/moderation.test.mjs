import test from 'node:test'
import assert from 'node:assert/strict'
import { createModerationHandler } from '../api/_handlers/moderation.mjs'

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
  email = 'staff@example.invalid',
  reviewerClaim = true,
  userReviewerClaim = true,
  disabled = false,
  rateAllowed = true,
  reports = [{ id: 'rep-1', status: 'open' }],
  resolveResult = { status: 'resolved', resolution: 'dismissed', resolvedAt: 1000 },
  calls = [],
} = {}) {
  return () => ({
    auth: {
      async verifyIdToken(token) {
        calls.push(['verify', token])
        if (token !== 'valid-reviewer-token-fixture') throw new Error('Invalid token')
        return { uid: 'mod-1', email, email_verified: true, verificationReviewer: reviewerClaim }
      },
      async getUser(uid) {
        calls.push(['getUser', uid])
        return {
          uid,
          disabled,
          email, emailVerified: true, customClaims: { verificationReviewer: userReviewerClaim },
        }
      },
    },
    store: {
      async consumeRateLimit(key) {
        calls.push(['limit', key])
        return rateAllowed
      },
      async listReports(status) {
        calls.push(['listReports', status])
        return reports
      },
      async resolveReport(reportId, reviewerUid, resolution, notes) {
        calls.push(['resolveReport', reportId, reviewerUid, resolution, notes])
        return resolveResult
      },
      async auditReview(actor, action, subject) {
        calls.push(['auditReview', actor, action, subject])
      },
    },
  })
}

function makeReq(overrides = {}) {
  return {
    method: 'GET',
    url: '/api/moderation?status=open',
    headers: {
      authorization: 'Bearer valid-reviewer-token-fixture',
      origin: 'https://app.example',
      host: 'app.example',
    },
    ...overrides,
  }
}

test('moderation rejects non-reviewers and invalid methods', async () => {
  const nonReviewer = createModerationHandler({
    getService: makeService({ userReviewerClaim: false }),
  })
  const nonReviewerRes = mockResponse()
  await nonReviewer(makeReq(), nonReviewerRes)
  assert.equal(nonReviewerRes.statusCode, 403)

  const methodHandler = createModerationHandler({ getService: makeService() })
  const delRes = mockResponse()
  await methodHandler(makeReq({ method: 'DELETE' }), delRes)
  assert.equal(delRes.statusCode, 405)
})

test('moderation GET lists reports and rejects invalid status', async () => {
  const calls = []
  const handler = createModerationHandler({ getService: makeService({ calls }) })

  const badStatusRes = mockResponse()
  await handler(makeReq({ url: '/api/moderation?status=pending' }), badStatusRes)
  assert.equal(badStatusRes.statusCode, 400)

  const okRes = mockResponse()
  await handler(makeReq({ url: '/api/moderation?status=open' }), okRes)
  assert.equal(okRes.statusCode, 200)
  assert.deepEqual(okRes.body, { reports: [{ id: 'rep-1', status: 'open' }] })
  assert.deepEqual(calls.at(-1), ['listReports', 'open'])
})

test('moderation POST validates input, resolves report, and logs audit', async () => {
  const calls = []
  const handler = createModerationHandler({ getService: makeService({ calls }) })

  const postHeaders = {
    ...makeReq().headers,
    'content-type': 'application/json',
  }

  const badRes = mockResponse()
  await handler(makeReq({
    method: 'POST',
    headers: postHeaders,
    body: { reportId: 'rep-1', resolution: 'ban' },
  }), badRes)
  assert.equal(badRes.statusCode, 400)

  const xssRes = mockResponse()
  await handler(makeReq({
    method: 'POST',
    headers: postHeaders,
    body: { reportId: 'rep-1', resolution: 'dismissed', notes: '<script>' },
  }), xssRes)
  assert.equal(xssRes.statusCode, 400)

  const okRes = mockResponse()
  await handler(makeReq({
    method: 'POST',
    headers: postHeaders,
    body: { reportId: 'rep-1', resolution: 'dismissed', notes: 'Resolved cleanly' },
  }), okRes)
  assert.equal(okRes.statusCode, 200)
  assert.deepEqual(calls.at(-2), ['resolveReport', 'rep-1', 'mod-1', 'dismissed', 'Resolved cleanly'])
  assert.deepEqual(calls.at(-1), ['auditReview', 'mod-1', 'report_dismissed', 'rep-1'])
})

test('moderation POST maps not_found and already_resolved', async () => {
  const postHeaders = {
    ...makeReq().headers,
    'content-type': 'application/json',
  }

  for (const [status, expectedCode] of [['not_found', 404], ['already_resolved', 409]]) {
    const handler = createModerationHandler({
      getService: makeService({ resolveResult: { status } }),
    })
    const res = mockResponse()
    await handler(makeReq({
      method: 'POST',
      headers: postHeaders,
      body: { reportId: 'rep-1', resolution: 'action_taken' },
    }), res)
    assert.equal(res.statusCode, expectedCode)
  }
})
test('reports check current staff permission, token permission and account type', async () => {
  for (const options of [{reviewerClaim:false}, {userReviewerClaim:false}, {disabled:true},
    {email:'student@student.allenisd.org'}]) {
    const res = mockResponse()
    await createModerationHandler({getService:makeService(options)})(makeReq(),res)
    assert.equal(res.statusCode,403)
  }
})
