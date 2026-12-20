import test from 'node:test'
import assert from 'node:assert/strict'
import { ageAt, eligibility, peerEligible } from '../src/eligibility.mjs'

const day = 86_400_000

test('UTC age handling treats leap-year birthdays correctly', () => {
  assert.equal(ageAt(Date.UTC(2012, 1, 29), Date.UTC(2026, 1, 28)), 13)
  assert.equal(ageAt(Date.UTC(2012, 1, 29), Date.UTC(2026, 2, 1)), 14)
  assert.equal(ageAt(Date.UTC(2012, 1, 29), Date.UTC(2031, 1, 28)), 18)
  assert.equal(ageAt(Date.UTC(2012, 1, 29), Date.UTC(2031, 2, 1)), 19)
  assert.equal(ageAt(Date.UTC(2012, 1, 29), Date.UTC(2011, 1, 28)), null)
})

test('independent enrollment evidence gates the 14 through 18 range', () => {
  const now = Date.UTC(2026, 11, 20)
  const base = {
    birthDate: Date.UTC(2008, 0, 1),
    campus: 'allen-high',
    emailVerified: true,
    emailDomain: 'student.allenisd.org',
    ageVerified: true,
    currentStudent: true,
    suspended: false,
    reviewRequired: false,
    verifiedAt: now - day,
    recheckAt: now + 30 * day,
    graduationAt: now + 365 * day,
  }
  assert.equal(eligibility(base, now), 'review')
  for (const change of [
    { campus: 'lowery' },
    { currentStudent: false },
    { suspended: true },
    { reviewRequired: true },
    { ageVerified: false },
  ]) assert.notEqual(eligibility({ ...base, ...change }, now), 'review')
  assert.equal(eligibility({ ...base, birthDate: Date.UTC(2012, 0, 1) }, now), 'review')
  assert.equal(eligibility({ ...base, birthDate: Date.UTC(2007, 0, 1) }, now), 'age')
})

test('peer policy closes adult-minor contact and applies distinct age gaps', () => {
  const now = Date.UTC(2026, 11, 20)
  const minor = { birthDate: Date.UTC(2010, 11, 20) }
  const minorPeer = { birthDate: Date.UTC(2012, 11, 20) }
  const adult = { birthDate: Date.UTC(2008, 11, 20) }
  assert.equal(peerEligible(minor, minorPeer, now), true)
  assert.equal(peerEligible(minor, adult, now), false)
  const under18Close = { birthDate: now - (16 * 365 + 700) * day }
  assert.equal(peerEligible(minor, under18Close, now), true)
  const under18Far = { birthDate: now - (16 * 365 + 800) * day }
  assert.equal(peerEligible(minor, under18Far, now), false)
})
