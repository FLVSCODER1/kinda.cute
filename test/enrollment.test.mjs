import test from 'node:test'
import assert from 'node:assert/strict'
import { enrollmentStatus } from '../src/enrollment.mjs'

const record = {
  campus: 'allen-high', ageYears: 16, emailVerified: true,
  emailDomain: 'student.allenisd.org', ageVerified: true,
  currentStudent: true, suspended: false, reviewRequired: false,
  verifiedAt: 100, recheckAt: 200, graduationAt: 300
}
const status = (changes, now = 150) => enrollmentStatus({ ...record, ...changes }, now)

test('a verified active student can advance only to profile review', () => {
  for (const ageYears of [14, 15, 16, 17, 18]) assert.equal(status({ ageYears }), 'review')
  for (const ageYears of [13, 19]) assert.equal(status({ ageYears }), 'age')
})
test('rejects district email alone and incomplete records', () => {
  assert.equal(enrollmentStatus({ emailVerified: true }, 150), 'hold')
  assert.equal(status({ emailDomain: 'allenisd.org' }), 'unverified')
  assert.equal(status({ emailDomain: 'student.allenisd.org.evil.example' }), 'unverified')
  for (const key of Object.keys(record)) assert.notEqual(status({ [key]: undefined }), 'review', key)
  assert.equal(status({ ageVerified: 'true' }), 'unverified')
  assert.equal(status({ currentStudent: false }), 'unverified')
  assert.equal(status({ ageYears: '16' }), 'unverified')
  assert.equal(status({ campus: 'lowery' }), 'campus')
})
test('a suspension or review flag takes effect immediately', () => {
  assert.equal(status({ suspended: true }), 'hold')
  assert.equal(status({ reviewRequired: true }), 'hold')
})
test('time boundaries are exclusive for rechecks and graduation', () => {
  assert.equal(status({}, 100), 'review')
  assert.equal(status({}, 199), 'review')
  assert.equal(status({}, 200), 'expired')
  assert.equal(status({ recheckAt: 350 }, 300), 'graduated')
  assert.equal(status({}, 300), 'graduated')
})
test('invalid, future or inverted timestamps cannot pass', () => {
  assert.equal(status({}, 99), 'unverified')
  assert.equal(status({}, NaN), 'unverified')
  assert.equal(status({ recheckAt: Infinity }), 'unverified')
  assert.equal(status({ graduationAt: 1 }), 'unverified')
})
