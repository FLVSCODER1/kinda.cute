import test from 'node:test'
import assert from 'node:assert/strict'
import { manualEvidence, enrollmentWorkflow } from '../server/enrollment-review.mjs'
import handler from '../api/enrollment.mjs'

const day = 86400000
const now = Date.UTC(2026, 11, 22)
const email = 'fixture@student.allenisd.org'
const profile = { firstName: 'Alex', lastName: 'Fixture', birthDate: Date.UTC(2010, 0, 1) }
const policy = {
  validUntil: now + 120 * day,
  graduationDates: { 2027: Date.UTC(2027, 4, 30) },
  reviewerUids: ['moderator'.repeat(3)],
}
const checked = {
  graduationYear: 2027,
  confirmations: ['name', 'email', 'birthday', 'campus', 'active', 'graduation'],
}

test('manual verification requires all checks, eligible age and a configured cutoff', () => {
  for (const field of checked.confirmations) {
    const confirmations = checked.confirmations.filter(item => item !== field)
    assert.equal(manualEvidence({ ...checked, confirmations }, profile, now, policy), null)
  }
  assert.equal(manualEvidence({ ...checked, graduationYear: 2030 }, profile, now, policy), null)
  assert.equal(manualEvidence(checked, { ...profile, birthDate: now }, now, policy), null)
  assert.equal(manualEvidence(checked, profile, now, policy).recheckAt, now + 90 * day)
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
    runTransaction: work => work({ get,
      update: (ref, value) => rows.set(ref.path, { ...rows.get(ref.path), ...value }),
      set: (ref, value) => rows.set(ref.path, value) }),
  }
  let time = now
  const run = enrollmentWorkflow({ auth, db, store: { consumeRateLimit: () => true },
    policy, clock: () => time })
  const request = { action: 'request' }
  assert.equal(await run(student, request), null)
  rows.set('identityVerificationRequests/' + student, { status: 'approved' })
  assert.equal(await run(student, { ...request, ageVerified: true }), null)
  assert.deepEqual(await run(student, request), { status: 'pending' })
  assert.equal(await run(student, request), null)
  const id = 'enrollmentReviews/' + student
  const check = { action: 'inspect', uid: student, requestId: rows.get(id).requestId }
  assert.equal(await run(student, check), null)
  assert.equal(await run(moderator, { ...check, uid: moderator }), null)
  assert.equal(await run(moderator, { ...check, birthDate: 1 }), null)
  assert.equal(await run(moderator, { ...check, requestId: 'obsolete' }), null)
  const first = await run(moderator, check)
  assert.equal(first.email, email)
  assert.equal(first.birthDate, profile.birthDate)
  assert.equal(first.photo, undefined)
  const approve = { ...check, action: 'approve', ...checked, ticket: first.ticket }
  assert.equal(await run(student, approve), null)
  assert.equal(await run(moderator, { ...approve, confirmations: [] }), null)
  assert.equal(await run(moderator, { ...approve, screenshot: 'not allowed' }), null)
  time += 300_001
  assert.equal(await run(moderator, approve), null)
  const fresh = await run(moderator, check)
  approve.ticket = fresh.ticket
  rows.set('profiles/' + student, { ...profile, firstName: 'Changed' })
  assert.equal(await run(moderator, approve), null)
  rows.set('profiles/' + student, profile)
  assert.deepEqual(await run(moderator, approve), { status: 'verified' })
  assert.equal(await run(moderator, approve), null)
  assert.equal(rows.get(id).reviewedBy, moderator)
  assert.equal(await run(moderator, check), null)
  assert.deepEqual(await run(student, null), { status: 'verified' })
  assert.equal(rows.get('verifiedEligibility/' + student).email, undefined)
  assert.equal(rows.has('discoverableProfiles/' + student), false)
  time += 91 * day
  assert.deepEqual(await run(student, request), { status: 'pending' })
  const renewal = { ...check, requestId: rows.get(id).requestId }
  const renewalTicket = await run(moderator, renewal)
  const decline = { ...renewal, action: 'decline', ticket: renewalTicket.ticket }
  assert.deepEqual(await run(moderator, decline), { status: 'unconfirmed' })
  assert.deepEqual(await run(student, null), { status: 'cooldown' })
  assert.equal(await run(student, request), null)
  time += day
  assert.deepEqual(await run(student, request), { status: 'pending' })
})

test('deployed handler is closed without an authorized reviewer policy', async () => {
  const res = { setHeader() {}, status(code) { this.code = code; return this }, json(value) { this.body = value } }
  await handler({ method: 'POST' }, res)
  assert.equal(res.code, 503)
  assert.equal(res.body.status, 'unavailable')
})
