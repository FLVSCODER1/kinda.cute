import test from 'node:test'
import assert from 'node:assert/strict'
import { createAccountService, AccountError } from '../server/account-service.mjs'

const now = Date.UTC(2026, 11, 20)
const ID_TOKEN = 'synthetic-firebase-id-token-long-enough'
const token = { uid: 'synthetic-user', email: 'student@student.allenisd.org', email_verified: true }

function fixture({ claims = token, user = null, eligibility = {}, rateLimit = true } = {}) {
  const saved = new Map()
  const verified = {
    status: 'verified',
    provider: 'persona',
    ageYears: 16,
    verifiedAt: now - 1000,
    validUntil: now + 60 * 24 * 60 * 60 * 1000,
    ...eligibility,
  }
  const calls = []
  const auth = {
    async verifyIdToken(value, checkRevoked) {
      calls.push({ value, checkRevoked })
      if (value !== ID_TOKEN) throw Error('invalid token')
      return claims
    },
    async getUser(uid) {
      assert.equal(uid, claims.uid)
      return user ?? {
        email: claims.email,
        emailVerified: claims.email_verified,
        disabled: false,
      }
    },
  }
  const store = {
    async getEligibility(uid) {
      assert.equal(uid, token.uid)
      return verified
    },
    async getProfile(uid) {
      return saved.get(uid) ?? null
    },
    async saveDraft(uid, value, timestamp) {
      assert.equal(uid, token.uid)
      if (!rateLimit) return null
      const profile = { ...value, status: 'draft', updatedAt: timestamp }
      saved.set(uid, profile)
      return profile
    },
    async consumeRateLimit(uid, timestamp, limit, windowMs) {
      assert.equal(uid, token.uid)
      assert.equal(timestamp, now)
      assert.equal(limit, 30)
      assert.equal(windowMs, 60_000)
      return rateLimit
    },
  }
  return {
    service: createAccountService({ auth, store, clock: () => now }),
    calls,
    saved,
  }
}

test('requires a verified student domain and checks Firebase revocation', async () => {
  const f = fixture()
  const profile = { displayName: 'Kai', bio: '', interests: [] }
  await f.service.saveDraft(ID_TOKEN, profile)
  assert.deepEqual(f.calls, [{ value: ID_TOKEN, checkRevoked: true }])

  for (const claims of [
    { ...token, email_verified: false },
    { ...token, email: 'student@allenisd.org' },
    { ...token, email: 'student@student.allenisd.org.attacker.test' },
    { ...token, uid: '' },
  ]) {
    const invalid = fixture({ claims })
    await assert.rejects(invalid.service.saveDraft(ID_TOKEN, profile), AccountError)
  }
  const disabled = fixture({ user: { ...token, disabled: true, emailVerified: true } })
  await assert.rejects(disabled.service.getProfile(ID_TOKEN), error =>
    error instanceof AccountError && error.status === 403,
  )
  const changedEmail = fixture({
    user: { email: 'student@other.example', emailVerified: true, disabled: false },
  })
  await assert.rejects(changedEmail.service.getProfile(ID_TOKEN), error =>
    error instanceof AccountError && error.status === 403,
  )
})

test('fails closed without recent Persona verification for ages 14 through 18', async () => {
  for (const eligibility of [
    { status: 'pending' },
    { provider: 'client' },
    { ageYears: 13 },
    { ageYears: 19 },
    { validUntil: now },
    { verifiedAt: now + 1 },
    { validUntil: now + 91 * 24 * 60 * 60 * 1000 },
    { validUntil: 'later' },
  ]) {
    const f = fixture({ eligibility })
    await assert.rejects(f.service.getProfile(ID_TOKEN), error =>
      error instanceof AccountError && error.status === 403,
    )
  }
})

test('profile writes are drafts and never accept identity or verification fields', async () => {
  const f = fixture()
  const result = await f.service.saveDraft(ID_TOKEN, {
    displayName: '  Kai  ',
    bio: '  Likes music.  ',
    interests: ['Music', 'Art', 'Music'],
  })
  assert.deepEqual(result, {
    displayName: 'Kai',
    bio: 'Likes music.',
    interests: ['Music', 'Art'],
    status: 'draft',
    updatedAt: now,
  })
  assert.equal(f.saved.get(token.uid).email, undefined)
  assert.equal(f.saved.get(token.uid).ageYears, undefined)
  assert.deepEqual(await f.service.getProfile(ID_TOKEN), result)
})

test('rejects contact details, oversized fields, unexpected keys, and rate-limit denial', async () => {
  const valid = { displayName: 'Kai', bio: '', interests: [] }
  for (const input of [
    { ...valid, displayName: 'Kai@school.example' },
    { ...valid, bio: 'Reach me at 202-555-0142' },
    { ...valid, interests: ['https://example.invalid'] },
    { ...valid, email: token.email },
    { ...valid, bio: 'x'.repeat(301) },
    { ...valid, bio: '<script>alert(1)</script>' },
    { ...valid, interests: Array.from({ length: 11 }, (_, i) => 'Interest ' + i) },
  ]) {
    const f = fixture()
    await assert.rejects(f.service.saveDraft(ID_TOKEN, input), error =>
      error instanceof AccountError && error.status === 400,
    )
  }
  const throttled = fixture({ rateLimit: false })
  await assert.rejects(throttled.service.saveDraft(ID_TOKEN, valid), error =>
    error instanceof AccountError && error.status === 429,
  )
})

test('rate limit and re-verification race can stop writes after first authentication', async () => {
  const f = fixture()
  f.service = createAccountService({
    auth: {
      async verifyIdToken() { return token },
      async getUser() { return { email: token.email, emailVerified: true, disabled: false } },
    },
    store: {
      async getEligibility() {
        return {
          status: 'verified',
          provider: 'persona',
          ageYears: 16,
          verifiedAt: now - 1000,
          validUntil: now + 30_000,
        }
      },
      async consumeRateLimit() { return true },
      async saveDraft() { return null },
    },
    clock: () => now,
  })
  const profile = { displayName: 'Kai', bio: '', interests: [] }
  await assert.rejects(f.service.saveDraft(ID_TOKEN, profile), error =>
    error instanceof AccountError && error.status === 403,
  )
  assert.equal(f.saved.size, 0)
})
