import test from 'node:test'
import assert from 'node:assert/strict'
import { createDailySevenHandler } from '../api/_handlers/daily-seven.mjs'
import { rankDailySeven } from '../server/discovery.mjs'

const now = Date.UTC(2026, 11, 22)
const photo = 'data:image/jpeg;base64,/9j/2Q=='

function evidence(birthDate) {
  return {
    birthDate,
    ageVerified: true,
    campus: 'allen-high',
    emailVerified: true,
    emailDomain: 'student.allenisd.org',
    currentStudent: true,
    suspended: false,
    reviewRequired: false,
    verifiedAt: now - 1,
    recheckAt: now + 30 * 24 * 60 * 60 * 1000,
    graduationAt: now + 180 * 24 * 60 * 60 * 1000,
  }
}

function candidate(uid, interests, overrides = {}) {
  return {
    uid,
    optedIn: true,
    moderationStatus: 'approved',
    evidence: evidence(Date.UTC(2010, 5, 1)),
    profile: {
      displayName: uid,
      bio: 'A short bio',
      interests,
      photo,
    },
    ...overrides,
  }
}

test('Daily Seven ranks only verified, opted-in, approved peers and never returns identifiers', () => {
  const viewer = {
    uid: 'viewer',
    evidence: evidence(Date.UTC(2010, 4, 1)),
    profile: { interests: ['Music', 'Art'] },
  }
  const ranked = rankDailySeven(viewer, [
    candidate('two matches', ['Music', 'Art']),
    candidate('one match', ['Music']),
    candidate('not opted in', ['Music'], { optedIn: false }),
    candidate('not reviewed', ['Music'], { moderationStatus: 'pending' }),
    candidate('not eligible', ['Music'], { evidence: { ...evidence(Date.UTC(2010, 5, 1)), ageVerified: false } }),
    candidate('too far apart', ['Music'], { evidence: evidence(Date.UTC(2007, 0, 1)) }),
  ], now)

  assert.deepEqual(ranked.map(profile => profile.displayName), ['two matches', 'one match'])
  assert.equal(ranked[0].age, 16)
  assert.equal(Object.hasOwn(ranked[0], 'uid'), true)
  assert.equal(Object.hasOwn(ranked[0], 'birthDate'), false)
})

test('Daily Seven returns no candidates for a self-reported-only viewer', () => {
  const viewer = {
    uid: 'viewer',
    evidence: { ...evidence(Date.UTC(2010, 4, 1)), ageVerified: false },
    profile: { interests: ['Music'] },
  }
  assert.deepEqual(rankDailySeven(viewer, [candidate('peer', ['Music'])], now), [])
})

function response() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(name, value) { this.headers[name] = value },
    status(code) { this.statusCode = code; return this },
    json(value) { this.body = value; return this },
  }
}

test('Daily Seven API requires same-origin verified sign-in and rate-limits reads', async () => {
  const calls = []
  const handler = createDailySevenHandler({
    now: () => now,
    getService: () => ({
      auth: {
        async verifyIdToken(token, checkRevoked) {
          calls.push(['verify', token, checkRevoked])
          return {
            uid: 'viewer',
            email: 'student@student.allenisd.org',
            email_verified: true,
          }
        },
        async getUser(uid) {
          calls.push(['user', uid])
          return {
            email: 'student@student.allenisd.org',
            emailVerified: true,
            disabled: false,
          }
        },
      },
      store: {
        async consumeRateLimit(...args) {
          calls.push(['limit', ...args])
          return true
        },
        async getDailySeven(uid, timestamp) {
          calls.push(['daily', uid, timestamp])
          return []
        },
      },
    }),
  })

  const denied = response()
  await handler({ method: 'GET', headers: { origin: 'https://other.example', host: 'app.example' } }, denied)
  assert.equal(denied.statusCode, 403)

  const result = response()
  await handler({
    method: 'GET',
    url: '/api/daily-seven',
    headers: {
      authorization: 'Bearer valid-token',
      origin: 'https://app.example',
      host: 'app.example',
    },
  }, result)
  assert.equal(result.statusCode, 200)
  assert.deepEqual(result.body, { availability: 'open', profiles: [] })
  assert.equal(result.headers['Cache-Control'], 'no-store')
  assert.equal(calls.at(-1)[0], 'daily')
  assert.equal(calls.some(([operation]) => operation === 'daily'), true)
})
