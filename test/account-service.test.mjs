import test from 'node:test'
import assert from 'node:assert/strict'
import { createAccountService, AccountError } from '../server/account-service.mjs'

const now = Date.UTC(2026, 11, 20)
const ID_TOKEN = 'synthetic-firebase-id-token-long-enough'
const PHOTO = 'data:image/jpeg;base64,/9j/2Q=='
const token = { uid: 'synthetic-user', email: 'student@student.allenisd.org', email_verified: true }

function fixture({ claims = token, user = null, rateLimit = true } = {}) {
  const saved = new Map()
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
    async getProfile(uid) {
      return saved.get(uid) ?? null
    },
    async createProfile(uid, value, birthDate, timestamp) {
      if (saved.get(uid)?.birthDate) return null
      const profile = { ...value, birthDate, status: 'private', updatedAt: timestamp }
      saved.set(uid, profile)
      return profile
    },
    async saveProfile(uid, value, timestamp) {
      assert.equal(uid, token.uid)
      const existing = saved.get(uid)
      if (!rateLimit || !existing?.birthDate) return null
      const profile = { ...value, birthDate: existing.birthDate, status: 'private', updatedAt: timestamp }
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
  const profile = { displayName: 'Kai', lastName: 'O’Neil', bio: '', interests: [], photo: PHOTO }
  await f.service.createProfile(ID_TOKEN, { ...profile, birthDate: '2009-12-20' })
  await f.service.saveProfile(ID_TOKEN, profile)
  assert.deepEqual(f.calls, [
    { value: ID_TOKEN, checkRevoked: true },
    { value: ID_TOKEN, checkRevoked: true },
  ])

  for (const claims of [
    { ...token, email_verified: false },
    { ...token, email: 'student@allenisd.org' },
    { ...token, email: 'student@student.allenisd.org.attacker.test' },
    { ...token, uid: '' },
  ]) {
    const invalid = fixture({ claims })
    await assert.rejects(invalid.service.saveProfile(ID_TOKEN, profile), AccountError)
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

test('profiles remain private and never accept identity or verification fields', async () => {
  const f = fixture()
  const result = await f.service.createProfile(ID_TOKEN, {
    displayName: '  Kai  ', lastName: 'O’Neil',
    bio: '  Likes music.  ',
    interests: ['Music', 'Art', 'Music'],
    photo: PHOTO,
    birthDate: '2009-12-21',
  })
  assert.deepEqual(result, {
    firstName: 'Kai',
    displayName: 'Kai', lastName: 'O’Neil',
    bio: 'Likes music.',
    prompts: [],
    interests: ['Music', 'Art'],
    photo: PHOTO,
    status: 'private',
    updatedAt: now,
    age: 16,
    discoverable: false,
  })
  assert.equal(f.saved.get(token.uid).email, undefined)
  assert.equal(f.saved.get(token.uid).ageYears, undefined)
  assert.equal(f.saved.get(token.uid).birthDate, Date.UTC(2009, 11, 21))
  assert.deepEqual(await f.service.getProfile(ID_TOKEN), result)
})

test('initial setup validates and locks the private birth date while allowing profile edits', async () => {
  for (const birthDate of ['2026-02-30', '2027-01-01', '2009-1-01', '']) {
    const f = fixture()
    await assert.rejects(f.service.createProfile(ID_TOKEN, {
      displayName: 'Kai', lastName: 'O’Neil',
      bio: '',
      interests: [],
      photo: PHOTO,
      birthDate,
    }), error => error instanceof AccountError && error.status === 400)
  }

  const f = fixture()
  await f.service.createProfile(ID_TOKEN, {
    displayName: 'Kai', lastName: 'O’Neil',
    bio: '',
    interests: [],
    photo: PHOTO,
    birthDate: '2009-12-21',
  })
  await assert.rejects(f.service.createProfile(ID_TOKEN, {
    displayName: 'Kai', lastName: 'O’Neil',
    bio: '',
    interests: [],
    photo: PHOTO,
    birthDate: '2010-12-21',
  }), error => error instanceof AccountError && error.status === 409)

  await assert.rejects(f.service.saveProfile(ID_TOKEN, {
    displayName: 'Kai', lastName: 'O’Neil',
    bio: '',
    interests: [],
    photo: PHOTO,
    birthDate: '2010-12-21',
  }), error => error instanceof AccountError && error.status === 400)
  const edited = await f.service.saveProfile(ID_TOKEN, {
    displayName: 'Kai Two', lastName: 'O’Neil',
    bio: '',
    interests: [],
    photo: PHOTO,
  })
  assert.equal(edited.age, 16)
  assert.equal(f.saved.get(token.uid).birthDate, Date.UTC(2009, 11, 21))
  assert.equal(Object.hasOwn(edited, 'birthDate'), false)
})

test('rejects contact details, oversized fields, unexpected keys, and rate-limit denial', async () => {
  const valid = { displayName: 'Kai', lastName: 'O’Neil', bio: '', interests: [], photo: PHOTO }
  for (const input of [
    { ...valid, displayName: 'Kai@school.example' },
    { ...valid, bio: 'Reach me at 202-555-0142' },
    { ...valid, interests: ['https://example.invalid'] },
    { ...valid, lastName: ' ' },
    { ...valid, lastName: 'user@site.com' },
    { ...valid, photoVerified: true },
    { ...valid, prompts: ['x'.repeat(121)] },
    { ...valid, prompts: Array(7).fill('Test') },
    { ...valid, prompts: ['https://example.invalid'] },
    { ...valid, prompts: [false] },
    { ...valid, email: token.email },
    { ...valid, bio: 'x'.repeat(301) },
    { ...valid, bio: '<script>alert(1)</script>' },
    { ...valid, interests: Array.from({ length: 13 }, (_, i) => 'Interest ' + i) },
    { ...valid, photo: 'not-an-image' },
    { ...valid, photo: 'data:image/jpeg;base64,' + 'A'.repeat(700 * 1024) },
    { ...valid, photo: undefined },
  ]) {
    const f = fixture()
    await f.service.createProfile(ID_TOKEN, { ...valid, birthDate: '2009-12-21' })
    await assert.rejects(f.service.saveProfile(ID_TOKEN, input), error =>
      error instanceof AccountError && error.status === 400,
    )
  }
  const throttled = fixture({ rateLimit: false })
  await assert.rejects(throttled.service.saveProfile(ID_TOKEN, valid), error =>
    error instanceof AccountError && error.status === 429,
  )
})

test('rate limit and storage failure stop writes after first authentication', async () => {
  const f = fixture()
  f.service = createAccountService({
    auth: {
      async verifyIdToken() { return token },
      async getUser() { return { email: token.email, emailVerified: true, disabled: false } },
    },
    store: {
      async consumeRateLimit() { return true },
      async getProfile() { return { birthDate: Date.UTC(2009, 11, 21) } },
      async saveProfile() { return null },
    },
    clock: () => now,
  })
  const profile = { displayName: 'Kai', lastName: 'O’Neil', bio: '', interests: [], photo: PHOTO }
  await assert.rejects(f.service.saveProfile(ID_TOKEN, profile), error =>
    error instanceof AccountError && error.status === 503,
  )
  assert.equal(f.saved.size, 0)
})

test('private pack answers survive edits from both new and cached profile forms', async () => {
  const f = fixture()
  const fields = { displayName: 'Kai', lastName: 'Lee', interests: [], photo: PHOTO }
  const created = await f.service.createProfile(ID_TOKEN, {
    ...fields, birthDate: '2009-12-21', prompts: ['  Guitar  ', ''],
  })
  assert.deepEqual(created.prompts, ['Guitar', ''])
  const edited = await f.service.saveProfile(ID_TOKEN, { ...fields, bio: 'Music' })
  assert.deepEqual(edited.prompts, created.prompts)
  const cleared = await f.service.saveProfile(ID_TOKEN, { ...fields, prompts: [] })
  assert.deepEqual(cleared.prompts, [])
})

test('private card edits round-trip without allowing review flags or unsafe answers', async () => {
  const f = fixture()
  const fields = { displayName: 'Kai', lastName: 'Lee', interests: [], photo: PHOTO }
  const card = {
    style: [1, 'Dots', 'Thin', 'Rounded', 'Classic'],
    questions: ['My ideal Saturday…'], answers: ['Guitar'], gallery: ['data:image/jpeg;base64,/9gA/9k='],
  }
  await f.service.createProfile(ID_TOKEN, { ...fields, birthDate: '2009-12-21' })
  const edited = await f.service.saveProfile(ID_TOKEN, { ...fields, card })
  assert.deepEqual(edited.card, card)
  assert.equal(edited.status, 'private')
  assert.deepEqual((await f.service.saveProfile(ID_TOKEN, fields)).card, card)
  for (const change of [
    { approved: true }, { gallery: [PHOTO] }, { gallery: ['https://example.org/photo'] },
    { style: [] }, { answers: ['https://example.org'] }, { questions: ['unknown'] },
  ]) {
    await assert.rejects(f.service.saveProfile(ID_TOKEN, { ...fields, card: { ...card, ...change } }),
      error => error.status === 400)
  }
})
