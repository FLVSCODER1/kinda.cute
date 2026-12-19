import test from 'node:test'
import assert from 'node:assert/strict'
import { createSessionService } from '../server/sessions.mjs'

const start = Date.UTC(2026, 11, 19)
const subject = 'synthetic-a'
function fixture(changes = {}) {
  let now = start
  const identity = {
    subject, revision: 'v1',
    record: {
      campus: 'allen-high', ageYears: 16, emailVerified: true, ageVerified: true,
      currentStudent: true, suspended: false, reviewRequired: false,
      verifiedAt: start, recheckAt: start + 3_600_000, graduationAt: start + 7_200_000,
      ...changes
    }
  }
  const proofs = new Set(['one', 'two'])
  const provider = {
    async consume(proof) { return proofs.delete(proof) ? subject : null },
    async lookup(id) { return id === subject ? structuredClone(identity) : null }
  }
  const service = createSessionService(provider, () => now)
  return {
    ...service, provider, identity,
    advance(ms) { now += ms },
    allowed: token => service.authorize(token, 'draft:read', subject)
  }
}

test('only single-use provider proof works, never client flags or a guessed subject', async () => {
  const f = fixture()
  for (const proof of [undefined, '', ' ', subject, f.identity]) assert.equal(await f.issue(proof), null)
  const results = await Promise.all([f.issue('one'), f.issue('one')])
  assert.equal(results.filter(Boolean).length, 1)
  f.provider.consume = async () => { throw Error('offline') }
  assert.equal(await f.issue('two'), null)
})

test('missing evidence, stale enrollment and mismatched provider responses deny issuance', async () => {
  for (const changes of [{ ageVerified: false }, { campus: 'other' }, { suspended: true },
    { currentStudent: false }, { recheckAt: start }, { ageYears: 19 }]) {
    assert.equal(await fixture(changes).issue('one'), null)
  }
  for (const changes of [{ subject: 'synthetic-b' }, { revision: '' }, { record: null }]) {
    const f = fixture()
    Object.assign(f.identity, changes)
    assert.equal(await f.issue('one'), null)
  }
})

test('only access to the verified subject’s own draft is available', async () => {
  const f = fixture()
  const result = await f.issue('one')
  assert.deepEqual(Object.keys(result).sort(), ['expiresAt', 'token'])
  const { token } = result
  assert.equal(await f.allowed(token), true)
  assert.equal(await f.authorize(token, 'draft:write', subject), true)
  assert.equal(await f.authorize(token, 'draft:read', 'synthetic-b'), false)
  for (const action of ['signup', 'match', 'message', 'admin', 'draft:delete', undefined]) {
    assert.equal(await f.authorize(token, action, subject), false)
  }
  for (const invalid of [undefined, {}, '', token + 'x', 'x'.repeat(43)]) assert.equal(await f.allowed(invalid), false)
  assert.equal(await fixture().allowed(token), false)
})

test('absolute expiry is capped at the next recheck or graduation', async () => {
  for (const changes of [{}, { recheckAt: start + 40 }, { graduationAt: start + 50 }]) {
    const f = fixture(changes)
    const { token, expiresAt } = await f.issue('one')
    assert.equal(expiresAt, changes.recheckAt ?? changes.graduationAt ?? start + 900_000)
    f.advance(expiresAt - start - 1)
    assert.equal(await f.allowed(token), true)
    f.advance(1)
    assert.equal(await f.allowed(token), false)
  }
})

test('revocation is idempotent and scoped to a session, a revision change invalidates the others', async () => {
  const f = fixture()
  const a = await f.issue('one')
  const b = await f.issue('two')
  assert.notEqual(a.token, b.token)
  f.revoke(a.token)
  f.revoke(a.token)
  assert.equal(await f.allowed(a.token), false)
  assert.equal(await f.allowed(b.token), true)
  f.identity.revision = 'v2'
  assert.equal(await f.allowed(b.token), false)
})

test('loss of evidence, flags or a provider outage invalidate the session permanently', async () => {
  for (const response of [null, { subject: 'different' }, { record: { reviewRequired: true } }, 'offline']) {
    const f = fixture()
    const { token } = await f.issue('one')
    const original = f.provider.lookup
    f.provider.lookup = async () => {
      if (response === 'offline') throw Error('offline')
      if (!response) return null
      return { ...f.identity, ...response, record: { ...f.identity.record, ...response.record } }
    }
    assert.equal(await f.allowed(token), false)
    f.provider.lookup = original
    assert.equal(await f.allowed(token), false)
  }
})

test('logout and clock changes during lookup cannot restore access', async () => {
  for (const event of ['logout', 'expire', 'rollback']) {
    const f = fixture()
    const { token } = await f.issue('one')
    const { promise, resolve } = Promise.withResolvers()
    f.provider.lookup = () => promise
    const pending = f.allowed(token)
    if (event === 'logout') f.revoke(token)
    else f.advance(event === 'expire' ? 900_000 : -1)
    resolve(f.identity)
    assert.equal(await pending, false)
  }
})
