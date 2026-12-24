import test from 'node:test'
import assert from 'node:assert/strict'
import { manualEvidence, enrollmentWorkflow, enrollmentPolicyFromEnvironment } from '../server/enrollment-review.mjs'
import { createEnrollmentHandler } from '../api/enrollment.mjs'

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

test('Skyward screenshot submission is private, reviewer-bound and independent of photo identity', async () => {
  const student = 'student'.repeat(4)
  const moderator = 'moderator'.repeat(3)
  const rows = new Map([['profiles/' + student, profile]])
  const document = path => ({
    path,
    get() { return get(this) },
    collection(name) { return { doc(id) { return document(path + '/' + name + '/' + id) } } },
  })
  const get = async ref => ({ exists: rows.has(ref.path), data: () => rows.get(ref.path) })
  const db = {
    collection(name) { return { doc(id) { return document(name + '/' + id) } } },
    runTransaction: work => work({
      get,
      getAll: async (...refs) => Promise.all(refs.map(get)),
      update: (ref, value) => rows.set(ref.path, { ...rows.get(ref.path), ...value }),
      set: (ref, value) => rows.set(ref.path, value),
      delete: ref => rows.delete(ref.path),
    }),
  }
  const auth = {
    async verifyIdToken(uid) {
      return { uid, email: uid === student ? email : 'staff@example.org',
        email_verified: true, verificationReviewer: uid === moderator }
    },
    async getUser(uid) {
      return { email: uid === student ? email : 'staff@example.org', emailVerified: true,
        disabled: false, customClaims: { verificationReviewer: uid === moderator } }
    },
  }
  let time = now
  const run = enrollmentWorkflow({ auth, db, store: { consumeRateLimit: () => true }, policy, clock: () => time })
  const screenshot = { mime: 'image/png', data: Buffer.from([137,80,78,71,13,10,26,10]).toString('base64') }
  assert.deepEqual(await run(student, null), { status: 'identity_required' })
  rows.set('identityVerificationRequests/' + student, { status: 'approved' })
  assert.equal(await run(student, { action: 'request' }), null)
  assert.equal(await run(student, { action: 'request', screenshot: { ...screenshot, mime: 'image/jpeg' } }), null)
  assert.deepEqual(await run(student, { action: 'request', screenshot }), { status: 'pending' })
  const id = 'enrollmentReviews/' + student
  const row = rows.get(id)
  assert.equal(row.status, 'pending')
  assert.equal(rows.get(id + '/enrollmentReviewEvidence/0').segment.length > 0, true)
  const check = { action: 'inspect', uid: student, requestId: row.requestId }
  assert.equal(await run(student, check), null)
  const first = await run(moderator, check)
  assert.equal(first.email, email)
  assert.equal(first.birthDate, profile.birthDate)
  assert.equal(first.screenshot, screenshot.data)
  assert.equal(first.screenshotMime, 'image/png')
  const approve = { ...check, action: 'approve', ...checked, ticket: first.ticket }
  assert.equal(await run(student, approve), null)
  assert.equal(await run(moderator, { ...approve, confirmations: [] }), null)
  assert.equal(await run(moderator, { ...approve, screenshot: 'forbidden' }), null)
  time += 300_001
  assert.equal(await run(moderator, approve), null)
  const fresh = await run(moderator, check)
  approve.ticket = fresh.ticket
  rows.set('profiles/' + student, { ...profile, firstName: 'Changed' })
  assert.equal(await run(moderator, approve), null)
  rows.set('profiles/' + student, profile)
  assert.deepEqual(await run(moderator, approve), { status: 'verified' })
  assert.equal(rows.get(id).reviewedBy, moderator)
  assert.equal(rows.get(id).method, 'manual-skyward-screenshot')
  assert.equal(rows.has(id + '/enrollmentReviewEvidence/0'), false)
  assert.equal(rows.has('discoverableProfiles/' + student), false)
  assert.deepEqual(await run(student, null), { status: 'verified' })
})

test('policy only activates with explicit reviewer, validity and graduation configuration', () => {
  assert.equal(enrollmentPolicyFromEnvironment({}), null)
  const value = enrollmentPolicyFromEnvironment({
    SCHOOL_REVIEWER_UIDS: 'staff-uid',
    SCHOOL_REVIEW_POLICY_VALID_UNTIL: String(now + day),
    SCHOOL_GRADUATION_DATES: JSON.stringify({ 2027: Date.UTC(2027, 4, 30) }),
  })
  assert.deepEqual(value, { reviewerUids: ['staff-uid'], validUntil: now + day,
    graduationDates: { 2027: Date.UTC(2027, 4, 30) } })
})

test('deployed handler is closed without an authorized reviewer policy', async () => {
  const res = { setHeader() {}, status(code) { this.code = code; return this }, json(value) { this.body = value } }
  const handler = createEnrollmentHandler({ policy: null })
  await handler({ method: 'POST' }, res)
  assert.equal(res.code, 503)
  assert.equal(res.body.status, 'unavailable')
})
