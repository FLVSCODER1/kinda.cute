import test from 'node:test'
import assert from 'node:assert/strict'
import { createVerificationService, VerificationError } from '../server/verification-service.mjs'

const STUDENT_TOKEN = 'synthetic-student-token-with-enough-length'
const REVIEWER_TOKEN = 'synthetic-reviewer-token-with-enough-length'
const CHALLENGE_ID = '123e4567-e89b-42d3-a456-426614174000'
const PHOTO = 'data:image/jpeg;base64,/9j/2Q=='
const originalPhotoBytes = Buffer.concat([
  Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x0a]),
  Buffer.from('Exif\0\0GPS test bytes'),
  Buffer.from([0xff, 0xd9]),
])
const PHOTO_WITH_EXIF = `data:image/jpeg;base64,${originalPhotoBytes.toString('base64')}`
const start = Date.UTC(2026, 11, 22, 12)

function fixture() {
  let now = start
  const challenges = new Map()
  const requests = new Map()
  const rateLimits = new Map()
  const users = {
    'student-uid': {
      email: 'student@student.allenisd.org',
      emailVerified: true,
      disabled: false,
      customClaims: {},
    },
    'reviewer-uid': {
      email: 'reviewer@school.example',
      emailVerified: true,
      disabled: false,
      customClaims: { verificationReviewer: true },
    },
  }
  const auth = {
    async verifyIdToken(token, checkRevoked) {
      assert.equal(checkRevoked, true)
      if (token === STUDENT_TOKEN) {
        return {
          uid: 'student-uid',
          email: users['student-uid'].email,
          email_verified: true,
        }
      }
      if (token === REVIEWER_TOKEN) {
        return {
          uid: 'reviewer-uid',
          email: users['reviewer-uid'].email,
          email_verified: true,
          verificationReviewer: true,
        }
      }
      throw new Error('Invalid token')
    },
    async getUser(uid) {
      if (!users[uid]) throw Object.assign(new Error('Missing user'), { code: 'auth/user-not-found' })
      return users[uid]
    },
  }
  const audit = []
  const store = {
    auditReview: (...args) => audit.push(args),
    async consumeRateLimit(key, timestamp, limit, windowMs) {
      const current = rateLimits.get(key)
      const window = current && timestamp - current.start < windowMs
        ? current : { start: timestamp, count: 0 }
      if (window.count >= limit) return false
      rateLimits.set(key, { start: window.start, count: window.count + 1 })
      assert.equal(timestamp, now)
      assert.ok(windowMs > 0)
      return true
    },
    async getProfileName(uid) {
      return uid === 'student-uid' ? { displayName: 'Kai', lastName: 'Lee' } : null
    },
    async createVerificationChallenge(uid, challenge, timestamp) {
      const request = requests.get(uid)
      if (request?.status === 'approved' ||
          (request?.status === 'pending' && request.expiresAt > timestamp)) return false
      challenges.set(uid, challenge)
      return true
    },
    async createVerificationRequest(uid, input, timestamp) {
      const challenge = challenges.get(uid)
      const current = requests.get(uid)
      if (!challenge || challenge.challengeId !== input.challengeId ||
          challenge.expiresAt <= timestamp || current?.status === 'approved' ||
          (current?.status === 'pending' && current.expiresAt > timestamp)) return false
      requests.set(uid, {
        uid,
        email: input.email,
        displayName: 'Kai Lee',
        code: challenge.code,
        photo: input.photo,
        status: 'pending',
        submittedAt: timestamp,
        expiresAt: timestamp + 7 * 24 * 60 * 60 * 1000,
      })
      challenges.delete(uid)
      return true
    },
    async getVerificationStatus(uid, timestamp) {
      const request = requests.get(uid)
      if (!request) return null
      if (request.status === 'pending' && request.expiresAt <= timestamp) {
        requests.delete(uid)
        return null
      }
      return {
        status: request.status,
        submittedAt: request.submittedAt,
        reviewedAt: request.reviewedAt,
      }
    },
    async listPendingVerificationRequests(timestamp) {
      return [...requests.values()]
        .filter(request => request.status === 'pending' && request.expiresAt > timestamp)
        .map(({ uid, email, displayName, code, submittedAt }) => ({
          uid,
          email,
          displayName,
          code,
          submittedAt,
        }))
    },
    async getPendingVerificationPhoto(uid, timestamp) {
      const request = requests.get(uid)
      return request?.status === 'pending' && request.expiresAt > timestamp ? request.photo : null
    },
    async decideVerificationRequest(uid, reviewerUid, decision, timestamp) {
      const request = requests.get(uid)
      if (!request || request.status !== 'pending' || request.expiresAt <= timestamp) return null
      requests.set(uid, {
        uid,
        status: decision,
        submittedAt: request.submittedAt,
        reviewedAt: timestamp,
        reviewedBy: reviewerUid,
      })
      return { reviewedAt: timestamp }
    },
  }
  const service = createVerificationService({
    auth,
    store,
    clock: () => now,
    makeId: () => CHALLENGE_ID,
    makeCode: () => '482915',
  })
  return {
    service,
    audit,
    requests,
    setNow(value) { now = value },
  }
}

test('six challenge requests per 24 hours, resetting from the first request', async () => {
  const f = fixture()
  const day = 24 * 60 * 60 * 1000
  for (let i = 0; i < 6; i++) {
    f.setNow(start + i * 60_000)
    await f.service.createChallenge(STUDENT_TOKEN)
  }
  f.setNow(start + day - 1)
  await assert.rejects(f.service.createChallenge(STUDENT_TOKEN), {
    status: 429, message: /6 code requests.*24 hours/,
  })
  f.setNow(start + day)
  await f.service.createChallenge(STUDENT_TOKEN)
})

test('verification accepts 2 MiB exactly and rejects one byte over without consuming the code', async () => {
  const f = fixture()
  const { challengeId } = await f.service.createChallenge(STUDENT_TOKEN)
  function submit(size) {
    const bytes = Buffer.alloc(size)
    bytes.writeUInt16BE(0xffd8, 0)
    bytes.writeUInt16BE(0xffd9, size - 2)
    return f.service.submit(STUDENT_TOKEN, { challengeId, photo: 'data:image/jpeg;base64,' + bytes.toString('base64') })
  }
  await assert.rejects(submit(2097153), { status: 400 })
  assert.equal((await submit(2097152)).status, 'pending')
})

test('one-time challenge submits the untouched JPEG privately and cannot be replayed', async () => {
  const f = fixture()
  const challenge = await f.service.createChallenge(STUDENT_TOKEN)
  assert.deepEqual(challenge, {
    challengeId: CHALLENGE_ID,
    code: '482915',
    expiresAt: start + 10 * 60 * 1000,
  })
  const submitted = await f.service.submit(STUDENT_TOKEN, {
    challengeId: challenge.challengeId,
    photo: PHOTO_WITH_EXIF,
  })
  assert.deepEqual(submitted, { status: 'pending', submittedAt: start })
  assert.equal(f.requests.get('student-uid').photo, PHOTO_WITH_EXIF)
  assert.equal(f.requests.get('student-uid').code, challenge.code)
  assert.deepEqual(await f.service.status(STUDENT_TOKEN), { status: 'pending', submittedAt: start })
  await assert.rejects(
    f.service.submit(STUDENT_TOKEN, { challengeId: challenge.challengeId, photo: PHOTO }),
    error => error instanceof VerificationError && error.status === 409,
  )
  await assert.rejects(
    f.service.createChallenge(STUDENT_TOKEN),
    error => error instanceof VerificationError && error.status === 409,
  )
})

test('challenges expire and only canonical bounded JPEG data is accepted', async () => {
  const f = fixture()
  const challenge = await f.service.createChallenge(STUDENT_TOKEN)
  f.setNow(start + 10 * 60 * 1000)
  await assert.rejects(
    f.service.submit(STUDENT_TOKEN, { challengeId: challenge.challengeId, photo: PHOTO }),
    error => error instanceof VerificationError && error.status === 409,
  )

  const next = await f.service.createChallenge(STUDENT_TOKEN)
  for (const photo of [
    'data:image/jpeg;base64,AAAA',
    'data:image/png;base64,/9j/2Q==',
    'data:image/jpeg;base64,/9j/2Q',
    `data:image/jpeg;base64,${Buffer.alloc(651 * 1024, 1).toString('base64')}`,
  ]) {
    await assert.rejects(
      f.service.submit(STUDENT_TOKEN, { challengeId: next.challengeId, photo }),
      error => error instanceof VerificationError && error.status === 400,
    )
  }
})

test('only an admin-provisioned reviewer can inspect requests and decisions delete the photo', async () => {
  const f = fixture()
  const challenge = await f.service.createChallenge(STUDENT_TOKEN)
  await f.service.submit(STUDENT_TOKEN, { challengeId: challenge.challengeId, photo: PHOTO })
  assert.deepEqual(await f.service.pending(REVIEWER_TOKEN), [{
    uid: 'student-uid',
    email: 'student@student.allenisd.org',
    displayName: 'Kai Lee',
    code: '482915',
    submittedAt: start,
  }])
  assert.deepEqual(
    await f.service.pendingPhoto(REVIEWER_TOKEN, 'student-uid'),
    Buffer.from('/9j/2Q==', 'base64'),
  )
  await assert.rejects(
    f.service.pending(STUDENT_TOKEN),
    error => error instanceof VerificationError && error.status === 403,
  )

  const result = await f.service.decide(REVIEWER_TOKEN, { uid: 'student-uid', decision: 'approved' })
  assert.deepEqual(result, { status: 'approved', reviewedAt: start })
  assert.deepEqual(f.audit, [
    ['reviewer-uid', 'photo-list', null, start],
    ['reviewer-uid', 'photo-read', 'student-uid', start],
    ['reviewer-uid', 'photo-attempt-approved', 'student-uid', start],
  ])
  assert.equal(Object.hasOwn(f.requests.get('student-uid'), 'photo'), false)
  assert.equal(Object.hasOwn(f.requests.get('student-uid'), 'code'), false)
  assert.equal(Object.hasOwn(f.requests.get('student-uid'), 'email'), false)
  assert.equal(Object.hasOwn(f.requests.get('student-uid'), 'displayName'), false)
  assert.deepEqual(await f.service.status(STUDENT_TOKEN), { status: 'approved', submittedAt: start, reviewedAt: start })
  await assert.rejects(
    f.service.pendingPhoto(REVIEWER_TOKEN, 'student-uid'),
    error => error instanceof VerificationError && error.status === 404,
  )
})

test('review claim must also be present on the current Firebase user record', async () => {
  const f = fixture()
  const service = createVerificationService({
    auth: {
      async verifyIdToken() {
        return {
          uid: 'student-uid',
          email: 'student@student.allenisd.org',
          email_verified: true,
          verificationReviewer: true,
        }
      },
      async getUser(uid) {
        return {
          email: 'student@student.allenisd.org',
          emailVerified: true,
          disabled: false,
          customClaims: {},
        }
      },
    },
    store: {},
  })
  await assert.rejects(
    service.pending('synthetic-token-long-enough'),
    error => error instanceof VerificationError && error.status === 403,
  )
})
