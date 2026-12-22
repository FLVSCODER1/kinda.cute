import test from 'node:test'
import assert from 'node:assert/strict'
import { Firestore, Transaction } from 'firebase-admin/firestore'
import { createAccountStore } from '../server/firebase-admin.mjs'

// Use SDK references and queries, but replace all network operations.
const sdk = new Firestore({ projectId: 'demo-verification-store' })
const collection = name => sdk.collection(name)

test('challenge reads only the name with a supported Firestore operation', async () => {
  assert.equal(typeof sdk.getAll, 'function')
  const store = createAccountStore({
    collection,
    async getAll(ref, options) {
      assert.equal(ref.path, 'profiles/' + ref.id)
      assert.deepEqual(options.fieldMask, ['displayName'])
      return [{ exists: ref.id === 'present', data: () => ({ displayName: 'Fixture' }) }]
    },
  })
  assert.deepEqual(await store.getProfileName('present'), { displayName: 'Fixture' })
  assert.equal(await store.getProfileName('missing'), null)
})

for (const operation of ['status', 'purge']) {
  test(operation + ' cleanup rechecks replacement on transaction retry', async () => {
    assert.equal(typeof Transaction.prototype.getAll, 'function')
    const ref = collection('identityVerificationRequests').doc('fixture')
    const store = createAccountStore({
      collection,
      async runTransaction(work) {
        async function attempt(expiresAt) {
          const deletes = []
          const row = { status: 'pending', submittedAt: 1, expiresAt: new Date(expiresAt), photoKey: 'fixture' }
          const snapshot = { exists: true, ref, data: () => row }
          const result = await work({
            async getAll(target, options) {
              assert.equal(target.path, ref.path)
              assert.deepEqual(options.fieldMask, ['status', 'submittedAt', 'reviewedAt', 'expiresAt', 'photoKey'])
              return [snapshot]
            },
            async get(query) {
              assert.ok(query.isEqual(collection('identityVerificationRequests')
                .select('status', 'expiresAt', 'photoKey').where('expiresAt', '<=', new Date(100)).limit(3)))
              return { docs: expiresAt <= 100 ? [snapshot] : [] }
            },
            delete(target) { deletes.push(target.path) },
          })
          const parts = [0, 1, 2].map(i => ref.path + '/identityVerificationRequests/' + i)
          assert.deepEqual(deletes, expiresAt <= 100 ? [...parts, ref.path] : [])
          return result
        }
        await attempt(100) // discarded transaction, not a committed deletion
        return attempt(200)
      },
    })
    if (operation === 'status') {
      assert.equal((await store.getVerificationStatus(ref.id, 100)).status, 'pending')
    } else {
      await store.purgeExpiredVerificationRequests(100)
    }
  })
}

test('large captures round-trip privately; incomplete or stale parts fail closed', async () => {
  const uid = 'fixture'
  const path = 'identityVerificationRequests/' + uid
  const rows = new Map([['identityVerificationChallenges/' + uid,
    { challengeId: 'one', expiresAt: new Date(50), code: '123456' }]])
  const snapshot = ref => ({ exists: rows.has(ref.path), data: () => rows.get(ref.path) })
  const store = createAccountStore({
    collection,
    async runTransaction(work) {
      return work({
        get: snapshot,
        getAll: (...refs) => refs.map(snapshot),
        set: (ref, data) => rows.set(ref.path, data),
        delete: ref => rows.delete(ref.path),
        update: (ref, data) => rows.set(ref.path, data),
      })
    },
  })
  const bytes = Buffer.alloc(2097152)
  bytes.writeUInt16BE(0xffd8, 0)
  bytes.writeUInt16BE(0xffd9, bytes.length - 2)
  const photo = 'data:image/jpeg;base64,' + bytes.toString('base64')
  assert.equal(await store.createVerificationRequest(uid, { challengeId: 'one', photo, expiresAt: 100 }, 1), true)
  assert.equal(rows.size, 4)
  assert.equal(rows.get(path).photo, undefined)
  for (const row of rows.values()) {
    assert.ok(Buffer.byteLength(JSON.stringify(row)) < 1024 * 1024)
    assert.equal(row.expiresAt.getTime(), 100)
  }
  assert.equal(await store.getPendingVerificationPhoto(uid, 2), photo)
  assert.equal(await store.getPendingVerificationPhoto(uid, 100), null)
  const key = path + '/identityVerificationRequests/1'
  const part = rows.get(key)
  rows.delete(key)
  assert.equal(await store.getPendingVerificationPhoto(uid, 2), null)
  rows.set(key, { ...part, photoKey: 'different' })
  assert.equal(await store.getPendingVerificationPhoto(uid, 2), null)
  rows.set(key, part)
  await store.decideVerificationRequest(uid, 'reviewer', 'rejected', 3)
  assert.deepEqual([...rows.keys()], [path])
  assert.equal(await store.getPendingVerificationPhoto(uid, 4), null)
  rows.set(path, { status: 'pending', expiresAt: new Date(100), photo: 'legacy' })
  assert.equal(await store.getPendingVerificationPhoto(uid, 5), 'legacy')
})
