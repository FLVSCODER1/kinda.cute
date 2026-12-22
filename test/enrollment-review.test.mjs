import test from 'node:test'
import assert from 'node:assert/strict'
import { compareEnrollment, enrollmentWorkflow } from '../server/enrollment-review.mjs'
import handler from '../api/enrollment.mjs'

const day = 86400000
const now = Date.UTC(2026, 11, 22)
const email = 'fixture@student.allenisd.org'
const profile = { firstName: 'Alex', lastName: 'Fixture', birthDate: Date.UTC(2010, 0, 1) }
const record = { ...profile, email, checkedAt: now, validUntil: now + 120 * day,
  graduationAt: now + 200 * day, campus: 'allen-high', ageVerified: true,
  currentStudent: true, suspended: false, reviewRequired: false }

test('trusted checks require matching, fresh evidence and cap validity', () => {
  for (const patch of [{ currentStudent: false }, { ageVerified: false }, { campus: 'other' },
    { lastName: 'Other' }, { birthDate: now }, { suspended: true }, { reviewRequired: true },
    { checkedAt: now - day }, { checkedAt: now + 1 }, { graduationAt: now }, { validUntil: now }]) {
    assert.equal(compareEnrollment({ ...record, ...patch }, profile, email, now), null)
  }
  assert.equal(compareEnrollment(record, profile, email, now).recheckAt, now + 90 * day)
  assert.equal(compareEnrollment({ ...record, graduationAt: now + day }, profile, email, now).recheckAt, now + day)
})

test('existing moderator UID checks a student once; clients cannot set evidence', async () => {
  const student = 'student'.repeat(4)
  const moderator = 'moderator'.repeat(3)
  const rows = new Map([['profiles/' + student, profile]])
  const auth = {
    async verifyIdToken(uid) {
      return { uid, email: uid === student ? email : 'staff@example.org',
        email_verified: true, verificationReviewer: uid === moderator }
    },
    async getUser(uid) {
      return { email: uid === student ? email : 'staff@example.org', emailVerified: true,
        customClaims: { verificationReviewer: uid === moderator } }
    },
  }
  const get = async ref => ({ data: () => rows.get(ref.path) })
  const db = {
    collection(name) {
      return { doc(id) { return { path: name + '/' + id, get() { return get(this) } } } }
    },
    runTransaction: work => work({ get, set: (ref, value) => rows.set(ref.path, value) }),
  }
  const run = enrollmentWorkflow({ auth, db, store: { consumeRateLimit: () => true },
    lookup: async value => value === email ? record : null, clock: () => now })
  const request = { action: 'request' }
  assert.equal(await run(student, request), null)
  rows.set('identityVerificationRequests/' + student, { status: 'approved' })
  assert.equal(await run(student, { ...request, ageVerified: true }), null)
  assert.deepEqual(await run(student, request), { status: 'pending' })
  assert.equal(await run(student, request), null)
  const id = 'enrollmentReviews/' + student
  const check = { action: 'check', uid: student, requestId: rows.get(id).requestId }
  assert.equal(await run(student, check), null)
  assert.equal(await run(moderator, { ...check, uid: moderator }), null)
  assert.equal(await run(moderator, { ...check, birthDate: 1 }), null)
  assert.equal(await run(moderator, { ...check, requestId: 'obsolete' }), null)
  assert.deepEqual(await run(moderator, check), { status: 'verified' })
  assert.equal(rows.get(id).reviewedBy, moderator)
  assert.equal(await run(moderator, check), null)
  assert.deepEqual(await run(student, null), { status: 'verified' })
  assert.equal(rows.get('verifiedEligibility/' + student).email, undefined)
  assert.equal(rows.has('discoverableProfiles/' + student), false)
})

test('deployed handler is closed without an authorized school connector', async () => {
  const res = { setHeader() {}, status(code) { this.code = code; return this }, json(value) { this.body = value } }
  await handler({ method: 'POST' }, res)
  assert.equal(res.code, 503)
  assert.equal(res.body.status, 'unavailable')
})
