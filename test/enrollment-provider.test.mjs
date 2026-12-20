import { testStore } from '../fixtures/session-store.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createEnrollmentProvider } from '../server/enrollment-provider.mjs'
import { createSessionService } from '../server/sessions.mjs'

const subject = 'fictional-account'
const sources = ['accounts', 'ages', 'roster']
function fixture() {
  const base = { subject, revision: 'r1', verifiedAt: 10, validUntil: 1000 }
  const rows = {
    accounts: {
      ...base,
      emailVerified: true,
      emailDomain: 'student.allenisd.org',
      suspended: false,
      reviewRequired: false,
    },
    ages: { ...base, ageVerified: true, ageYears: 17 },
    roster: {
      ...base, role: 'student', primaryCampus: 'allen-high', currentStudent: true,
      semesterEndsAt: 900, graduationAt: 2000
    }
  }
  const adapters = Object.fromEntries(sources.map(key => [key, {
    lookup: async id => id === subject ? rows[key] : null
  }]))
  const proofs = new Set(['synthetic-proof'])
  adapters.accounts.consume = async proof => proofs.delete(proof) ? subject : null
  const provider = createEnrollmentProvider(adapters)
  const service = createSessionService(provider, () => 100, testStore())
  return {
    rows, provider, adapters,
    issue: () => service.issue('synthetic-proof'),
    authorized: token => service.authorize(token, 'draft:read', subject)
  }
}

test('joins only matching server evidence and strips unnecessary details', async () => {
  const f = fixture()
  f.rows.ages.rawDocument = 'discard'
  f.rows.roster.contact = 'discard'
  const result = await f.provider.lookup(subject)
  assert.equal(JSON.stringify(result).includes('discard'), false)
  const session = await f.issue()
  assert.equal(await f.authorized(session.token), true)
  assert.equal(await f.issue(), null)
})

test('incomplete, mismatched, stale or future evidence from any source denies access', async () => {
  for (const key of sources) {
    for (const patch of [null, { subject: 'other' }, { revision: '' }, { verifiedAt: 101 },
      { validUntil: 100 }, { validUntil: '1001' }, { verifiedAt: undefined }]) {
      const f = fixture()
      f.rows[key] = patch && { ...f.rows[key], ...patch }
      assert.equal(await f.issue(), null, key)
    }
  }
})

test('account claims cannot replace age or primary enrollment evidence', async () => {
  for (const patch of [{ role: 'staff' }, { primaryCampus: 'other', schools: ['allen-high'] },
    { semesterEndsAt: undefined }, { semesterEndsAt: 100 }, { graduationAt: 100 },
    { currentStudent: false }]) {
    const f = fixture()
    Object.assign(f.rows.roster, patch)
    assert.equal(await f.issue(), null)
  }
  const f = fixture()
  Object.assign(f.rows.accounts, f.rows.ages)
  f.rows.ages.ageVerified = false
  assert.equal(await f.issue(), null)
})

test('only the exact student email domain passes the account gate', async () => {
  for (const domain of [undefined, 'allenisd.org', 'student.allenisd.org.evil.example', 'STUDENT.ALLENISD.ORG']) {
    const f = fixture()
    f.rows.accounts.emailDomain = domain
    assert.equal(await f.issue(), null)
  }
})

test('the earliest provider, semester or graduation cutoff caps the session', async () => {
  const standard = fixture()
  assert.equal((await standard.issue()).expiresAt, 900)
  for (const key of sources) {
    const f = fixture()
    f.rows[key].validUntil = 250
    assert.equal((await f.issue()).expiresAt, 250)
  }
  const senior = fixture()
  senior.rows.roster.graduationAt = 200
  assert.equal((await senior.issue()).expiresAt, 200)
})

test('three-month reverification caps every synthetic session', async () => {
  const f = fixture()
  f.rows.accounts.validUntil = 10_000_000_000
  f.rows.ages.validUntil = 10_000_000_000
  f.rows.roster.validUntil = 10_000_000_000
  f.rows.roster.semesterEndsAt = 10_000_000_000
  f.rows.roster.graduationAt = 10_000_000_000
  const result = await f.provider.lookup(subject)
  assert.equal(result.record.recheckAt, 10 + 90 * 24 * 60 * 60 * 1000)
})

test('a changed revision or unavailable upstream revokes an existing session', async () => {
  for (const key of sources) {
    const f = fixture()
    const { token } = await f.issue()
    f.rows[key].revision = 'r2'
    assert.equal(await f.authorized(token), false)
    const g = fixture()
    const other = await g.issue()
    const original = g.adapters[key].lookup
    g.adapters[key].lookup = async () => { throw Error('unavailable') }
    assert.equal(await g.authorized(other.token), false)
    g.adapters[key].lookup = original
    assert.equal(await g.authorized(other.token), false)
  }
})
