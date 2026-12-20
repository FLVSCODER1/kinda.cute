import { drainPermits, eraseSessions } from '../server/session-erasure.mjs'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { testStore } from '../fixtures/session-store.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createSessionService } from '../server/sessions.mjs'

const start = Date.UTC(2026, 11, 19)
const subject = 'synthetic-a'
function fixture(changes = {}, store = testStore()) {
  let now = start
  const identity = {
    subject, revision: 'v1',
    record: {
      campus: 'allen-high', ageYears: 16, emailVerified: true,
      emailDomain: 'student.allenisd.org', ageVerified: true,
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
  const service = createSessionService(provider, () => now, store)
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
  assert.equal(await f.revoke(a.token), true)
  assert.equal(await f.revoke(a.token), true)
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
    const entered = Promise.withResolvers()
    f.provider.lookup = () => {
      entered.resolve()
      return promise
    }
    const pending = f.allowed(token)
    await entered.promise
    if (event === 'logout') await f.revoke(token)
    else f.advance(event === 'expire' ? 900_000 : -1)
    resolve(f.identity)
    assert.equal(await pending, false)
  }
})

test('missing storage cannot create an isolated service', () => {
  assert.throws(() => createSessionService({}, Date.now), /store required/)
})

test('storage faults deny issue and authorization, and failed logout is observable', async t => {
  const store = testStore()
  t.after(() => store.close())
  const f = fixture({}, store)
  const { token } = await f.issue('one')
  store.get = async () => { throw Error('offline') }
  store.remove = async () => { throw Error('offline') }
  store.permits.remove = async () => false
  store.insert = async () => false
  assert.equal(await f.allowed(token), false)
  assert.equal(await f.revoke(token), false)
  assert.equal(await f.issue('two'), null)
})

function workers(t) {
  const dir = mkdtempSync(join(tmpdir(), 'synthetic-sessions-'))
  const stores = []
  t.after(() => {
    for (const store of stores) store.close()
    rmSync(dir, { recursive: true, force: true })
  })
  return () => {
    const store = testStore(join(dir, 'test.sqlite'))
    stores.push(store)
    return fixture({}, store)
  }
}

test('logout across connections wins during lookup and survives a new worker', async t => {
  const open = workers(t)
  const a = open(), b = open()
  const first = await a.issue('one'), second = await a.issue('two')
  assert.equal(await b.allowed(first.token), true)
  const entered = Promise.withResolvers(), resume = Promise.withResolvers()
  b.provider.lookup = async () => {
    entered.resolve()
    await resume.promise
    return b.identity
  }
  const pending = b.allowed(first.token)
  await entered.promise
  assert.equal(await a.revoke(first.token), true)
  resume.resolve()
  assert.equal(await pending, false)
  const c = open()
  assert.equal(await c.allowed(first.token), false)
  assert.equal(await c.allowed(second.token), true)
  assert.equal(await c.revoke(first.token), true)
})

test('expiry, suspension and revision changes invalidate other workers’ stale sessions', async t => {
  for (const reason of ['expiry', 'suspension', 'revision']) {
    const open = workers(t)
    const a = open(), b = open()
    const { token } = await a.issue('one')
    if (reason === 'expiry') b.advance(900_000)
    if (reason === 'suspension') b.identity.record.suspended = true
    if (reason === 'revision') b.identity.revision = 'v2'
    assert.equal(await b.allowed(token), false)
    assert.equal(await a.allowed(token), false)
  }
})

function logoutProcess(path, outage, token) {
  const worker = fileURLToPath(new URL('../fixtures/revoke-worker.mjs', import.meta.url))
  const result = spawnSync(process.execPath, [worker, path, outage], {
    input: token, encoding: 'utf8', timeout: 10_000
  })
  assert.equal(result.status, 0, result.stderr)
  return result.stdout
}

function database(t) {
  const dir = mkdtempSync(join(tmpdir(), 'session-recovery-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return join(dir, 'sessions.sqlite')
}

test('process restart after either store fails cannot revive a confirmed logout', async t => {
  for (const outage of ['sessions', 'permits']) {
    const path = database(t)
    const first = testStore(path)
    const service = fixture({}, first)
    const a = await service.issue('one')
    const b = await service.issue('two')
    first.close()
    assert.equal(logoutProcess(path, outage, a.token), 'confirmed')
    const reopened = testStore(path)
    try {
      const fresh = fixture({}, reopened)
      assert.equal(await fresh.allowed(a.token), false)
      assert.equal(await fresh.allowed(b.token), true)
      assert.equal(await fresh.revoke(a.token), true)
    } finally {
      reopened.close()
    }
  }
})

test('both writes offline requires a retry and a successful retry survives restart', async t => {
  const path = database(t)
  const store = testStore(path)
  const { token } = await fixture({}, store).issue('one')
  store.close()
  assert.equal(logoutProcess(path, 'both', token), 'unconfirmed')
  assert.equal(logoutProcess(path, 'healthy', token), 'confirmed')
  const reopened = testStore(path)
  try {
    assert.equal(await fixture({}, reopened).allowed(token), false)
  } finally {
    reopened.close()
  }
})

test('failed permit insert or expiry during insert never returns a live token', async t => {
  for (const failure of ['refused', 'lost response', 'expired']) {
    const store = testStore()
    t.after(() => store.close())
    const f = fixture({}, store)
    const insert = store.permits.insert
    let digest
    store.permits.insert = (...args) => {
      digest = args[0]
      if (failure === 'refused') return false
      insert(...args)
      if (failure === 'lost response') throw Error('no acknowledgement')
      f.advance(900_000)
      return true
    }
    assert.equal(await f.issue('one'), null)
    assert.match(digest, /^[0-9a-f]{64}$/)
    assert.equal(store.get(digest), undefined)
    assert.equal(store.permits.get(digest), undefined)
  }
})

test('permit unavailable, stale or malformed at either read denies a draft', async t => {
  for (const read of [1, 2]) {
    for (const bad of [undefined, true, start + 1, String(start + 900_000)]) {
      const store = testStore()
      t.after(() => store.close())
      const f = fixture({}, store)
      const { token } = await f.issue('one')
      const original = store.permits.get
      let count = 0
      store.permits.get = key => ++count === read ? bad : original(key)
      assert.equal(await f.allowed(token), false)
      assert.equal(count, read)
      store.permits.get = original
      assert.equal(await f.allowed(token), false)
    }
  }
})

test('a suspended subject stays revoked after a failed primary delete and a worker restart', async t => {
  const path = database(t)
  const store = testStore(path)
  const f = fixture({}, store)
  const { token } = await f.issue('one')
  store.remove = async () => false
  f.identity.record.suspended = true
  assert.equal(await f.allowed(token), false)
  store.close()
  const reopened = testStore(path)
  try {
    assert.equal(await fixture({}, reopened).allowed(token), false)
  } finally {
    reopened.close()
  }
})

test('stalled dependencies deny access and never count as deletion acknowledgements', { timeout: 3000 }, async t => {
  const store = testStore()
  t.after(() => store.close())
  const f = fixture({}, store)
  const service = createSessionService(f.provider, () => start, store, { timeoutMs: 25 })
  const { token } = await service.issue('one')
  const stuck = () => new Promise(() => {})
  const original = store.permits.remove
  const removeSession = store.remove
  store.remove = stuck
  store.permits.remove = stuck
  assert.equal(await service.revoke(token), false)
  store.permits.remove = original
  const lookup = f.provider.lookup
  f.provider.lookup = stuck
  assert.equal(await service.authorize(token, 'draft:read', subject), false)
  f.provider.lookup = lookup
  store.remove = removeSession
  assert.equal(await f.allowed(token), false)
  store.insert = stuck
  assert.equal(await service.issue('two'), null)
})

test('missing or aliased permits and invalid timeouts cannot start a service', t => {
  const store = testStore()
  t.after(() => store.close())
  assert.throws(() => createSessionService({}, Date.now, { ...store, permits: null }), /store required/)
  store.permits = store
  assert.throws(() => createSessionService({}, Date.now, store), /Separate permit/)
  assert.throws(() => createSessionService({}, Date.now, store, { timeoutMs: 0 }), RangeError)
})

test('a missing primary record cannot restore access after recovery', async t => {
  const store = testStore()
  t.after(() => store.close())
  const f = fixture({}, store)
  const { token } = await f.issue('one')
  const original = store.get
  store.get = () => undefined
  assert.equal(await f.allowed(token), false)
  store.get = original
  assert.equal(await f.allowed(token), false)
})

test('a partial logout interrupts a draft write that is waiting for evidence', async t => {
  for (const outage of ['sessions', 'permits']) {
    const path = database(t)
    const store = testStore(path)
    try {
      const f = fixture({}, store)
      const { token } = await f.issue('one')
      const entered = Promise.withResolvers()
      const resume = Promise.withResolvers()
      f.provider.lookup = () => {
        entered.resolve()
        return resume.promise
      }
      const pending = f.authorize(token, 'draft:write', subject)
      await entered.promise
      assert.equal(logoutProcess(path, outage, token), 'confirmed')
      resume.resolve(f.identity)
      assert.equal(await pending, false)
    } finally {
      store.close()
    }
  }
})

test('unknown tokens create no records and expired permits are purged with sessions', async t => {
  const store = testStore()
  t.after(() => store.close())
  const f = fixture({}, store)
  const keys = []
  const insert = store.permits.insert
  store.permits.insert = (...args) => {
    assert.equal(args.length, 4)
    assert.match(args[0], /^[a-f0-9]{64}$/)
    assert.equal(args[1] - args[2], 900_000)
    keys.push(args[0])
    return insert(...args)
  }
  assert.equal(await f.revoke('x'.repeat(43)), true)
  assert.equal(keys.length, 0)
  await f.issue('one')
  assert.equal(store.permits.get(keys[0]), start + 900_000)
  f.advance(900_000)
  await f.issue('two')
  assert.equal(keys.length, 2)
  assert.equal(store.get(keys[0]), undefined)
  assert.equal(store.permits.get(keys[0]), undefined)
  assert.equal(store.permits.get(keys[1]), start + 1_800_000)
})

test('emergency pause persists through restart and resume never restores old tokens', async t => {
  const path = database(t)
  const first = testStore(path)
  const f = fixture({}, first)
  const { token } = await f.issue('one')
  const admin = testStore(path)
  admin.pause()
  admin.close()
  first.close()
  const reopened = testStore(path)
  try {
    const worker = fixture({}, reopened)
    assert.equal(await worker.issue('one'), null)
    reopened.resume()
    assert.equal(await worker.allowed(token), false)
    const fresh = await worker.issue('one')
    assert.equal(await worker.allowed(fresh.token), true)
  } finally {
    reopened.close()
  }
})

test('pause and resume during provider lookup invalidate pending issuance and authorization', async t => {
  const path = database(t)
  const store = testStore(path)
  const admin = testStore(path)
  try {
    const f = fixture({}, store)
    const { token } = await f.issue('one')
    const entered = Promise.withResolvers()
    const resume = Promise.withResolvers()
    let waiting = 0
    f.provider.lookup = async () => {
      if (++waiting === 2) entered.resolve()
      await resume.promise
      return f.identity
    }
    const issue = f.issue('two')
    const read = f.allowed(token)
    await entered.promise
    admin.pause()
    admin.resume()
    resume.resolve()
    assert.equal(await issue, null)
    assert.equal(await read, false)
  } finally {
    admin.close()
    store.close()
  }
})

test('missing or invalid emergency control denies issue before consuming a proof', async t => {
  const store = testStore()
  t.after(() => store.close())
  const f = fixture({}, store)
  const healthy = store.permits.epoch
  for (const value of [undefined, 0, true, '1', -1, NaN]) {
    store.permits.epoch = () => value
    assert.equal(await f.issue('one'), null)
  }
  store.permits.epoch = healthy
  assert.ok(await f.issue('one'))
})

test('explicit cleanup removes both expired records without another login', async t => {
  const store = testStore()
  t.after(() => store.close())
  const f = fixture({}, store)
  const insert = store.insert
  const keys = []
  store.insert = (...args) => {
    keys.push(args[0])
    return insert(...args)
  }
  const first = await f.issue('one')
  f.advance(1000)
  const second = await f.issue('two')
  store.sweep(first.expiresAt)
  assert.equal(store.get(keys[0]), undefined)
  assert.equal(store.permits.get(keys[0]), undefined)
  assert.equal(store.get(keys[1]).expiresAt, second.expiresAt)
  assert.equal(store.permits.get(keys[1]), second.expiresAt)
})

test('subject erasure ends all owned sessions and preserves other owners across restart', async t => {
  const path = database(t)
  const store = testStore(path)
  const a = fixture({}, store)
  const b = fixture({}, store)
  b.identity.subject = 'synthetic-b'
  b.provider.consume = async () => b.identity.subject
  b.provider.lookup = async () => b.identity
  const first = await a.issue('one')
  const second = await a.issue('two')
  const other = await b.issue('one')
  assert.equal(await eraseSessions(store, subject), true)
  assert.equal(await eraseSessions(store, subject), true)
  const digests = store.pendingCleanup()
  assert.equal(digests.length, 2)
  for (const digest of digests) {
    assert.equal(store.get(digest), undefined)
    assert.equal(store.permits.get(digest), first.expiresAt)
  }
  assert.equal(await b.authorize(other.token, 'draft:read', b.identity.subject), true)
  store.permits.remove = async () => false
  assert.equal(await drainPermits(store), false)
  store.close()
  const reopened = testStore(path)
  try {
    assert.deepEqual(reopened.pendingCleanup(), digests)
    assert.equal(await drainPermits(reopened), true)
    for (const digest of digests) assert.equal(reopened.permits.get(digest), undefined)
    const fresh = fixture({}, reopened)
    assert.equal(await fresh.allowed(first.token), false)
    assert.equal(await fresh.allowed(second.token), false)
    const service = createSessionService(b.provider, () => start, reopened)
    assert.equal(await service.authorize(other.token, 'draft:read', b.identity.subject), true)
  } finally {
    reopened.close()
  }
})

test('erasure defeats proof, storage and authorization races on separate connections', async t => {
  for (const phase of ['consume', 'insert', 'draft']) {
    const path = database(t)
    const store = testStore(path)
    const maintenance = testStore(path)
    try {
      const f = fixture({}, store)
      const issued = await f.issue('one')
      const entered = Promise.withResolvers()
      const proceed = Promise.withResolvers()
      const target = phase === 'insert' ? store : f.provider
      const method = phase === 'draft' ? 'lookup' : phase
      const original = target[method]
      target[method] = async (...args) => {
        entered.resolve()
        await proceed.promise
        return original(...args)
      }
      const pending = phase === 'draft' ? f.allowed(issued.token) : f.issue('two')
      await entered.promise
      assert.equal(await eraseSessions(maintenance, subject), true)
      assert.equal(await drainPermits(maintenance), true)
      proceed.resolve()
      assert.equal(await pending, phase === 'draft' ? false : null)
      assert.equal(await f.allowed(issued.token), false)
      await eraseSessions(maintenance, subject)
      assert.deepEqual(maintenance.pendingCleanup(), [])
    } finally {
      store.close()
      maintenance.close()
    }
  }
})

test('missing deletion acknowledgement never marks work complete', async t => {
  const store = testStore()
  t.after(() => store.close())
  const f = fixture({}, store)
  await f.issue('one')
  for (const value of [undefined, {}, '', '  ']) assert.equal(await eraseSessions(store, value), false)
  assert.deepEqual(store.pendingCleanup(), [])
  assert.equal(await eraseSessions(store, subject), true)
  const finish = store.finishCleanup
  store.finishCleanup = () => { throw Error('offline') }
  assert.equal(await drainPermits(store), false)
  assert.equal(store.pendingCleanup().length, 1)
  store.finishCleanup = finish
  assert.equal(await drainPermits(store), true)
  assert.equal(await drainPermits(store), true)
  store.eraseSubject = async () => undefined
  assert.equal(await eraseSessions(store, subject), false)
})

test('cleanup limits each pass and retains outstanding permit work', async t => {
  const store = testStore()
  t.after(() => store.close())
  for (let i = 0; i < 65; i++) {
    const key = i.toString(16).padStart(64, '0')
    const record = { subject, revision: 'v1', issuedAt: start, expiresAt: start + 1000 }
    assert.equal(store.insert(key, record, store.generation()), true)
    assert.equal(store.permits.insert(key, record.expiresAt, start, store.permits.epoch()), true)
  }
  await eraseSessions(store, subject)
  assert.equal(await drainPermits(store), false)
  assert.equal(store.pendingCleanup().length, 1)
  assert.equal(await drainPermits(store), true)
})
