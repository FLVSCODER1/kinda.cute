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
          const row = { status: 'pending', submittedAt: 1, expiresAt: new Date(expiresAt) }
          const snapshot = { exists: true, ref, data: () => row }
          const result = await work({
            async getAll(target, options) {
              assert.equal(target.path, ref.path)
              assert.deepEqual(options.fieldMask, ['status', 'submittedAt', 'reviewedAt', 'expiresAt'])
              return [snapshot]
            },
            async get(query) {
              assert.ok(query.isEqual(collection('identityVerificationRequests')
                .select('status', 'expiresAt').where('expiresAt', '<=', new Date(100)).limit(50)))
              return { docs: expiresAt <= 100 ? [snapshot] : [] }
            },
            delete(target) { deletes.push(target.path) },
          })
          assert.deepEqual(deletes, expiresAt <= 100 ? [ref.path] : [])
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
