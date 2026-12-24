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
      assert.deepEqual(options.fieldMask, ['displayName', 'lastName'])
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
        update: (ref, data) => rows.set(ref.path, { ...rows.get(ref.path), ...data }),
      })
    },
  })
  const profile = 'profiles/' + uid
  rows.set(profile, { displayName: 'Kai', lastName: 'Lee' })
  const bytes = Buffer.alloc(2097152)
  bytes.writeUInt16BE(0xffd8, 0)
  bytes.writeUInt16BE(0xffd9, bytes.length - 2)
  const photo = 'data:image/jpeg;base64,' + bytes.toString('base64')
  assert.equal(await store.createVerificationRequest(uid, { challengeId: 'one', photo, expiresAt: 100 }, 1), true)
  assert.equal(rows.size, 5)
  assert.equal(rows.get(path).photo, undefined)
  assert.equal(rows.get(path).displayName, 'Kai Lee')
  for (const [id, row] of rows) {
    if (id === profile) continue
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
  assert.deepEqual([...rows.keys()], [profile, path])
  assert.equal(rows.get(profile).photoVerified, false)
  assert.equal(await store.getPendingVerificationPhoto(uid, 4), null)
  rows.set(path, { status: 'pending', expiresAt: new Date(100), photo: 'legacy' })
  assert.equal(await store.getPendingVerificationPhoto(uid, 5), 'legacy')
})

test('private profile owns DOB and only a matching review can set photoVerified', async () => {
  const rows = new Map()
  const snapshot = ref => ({ exists: rows.has(ref.path), data: () => rows.get(ref.path) })
  const store = createAccountStore({
    collection,
    async runTransaction(work) {
      return work({
        get: snapshot,
        set: (ref, data) => rows.set(ref.path, data),
        update: (ref, data) => rows.set(ref.path, { ...rows.get(ref.path), ...data }),
      })
    },
  })
  const name = { displayName: 'Kai', firstName: 'Kai', lastName: 'Lee' }
  const dob = Date.UTC(2009, 11, 21)
  await store.createProfile('new', name, dob, 1)
  assert.deepEqual([...rows.keys()], ['profiles/new'])
  assert.equal(rows.get('profiles/new').birthDate, dob)
  assert.equal(rows.get('profiles/new').photoVerified, false)
  assert.equal(await store.createProfile('new', name, dob + 1, 2), null)
  const request = { status: 'pending', displayName: 'Kai Lee', expiresAt: new Date(100) }
  rows.set('identityVerificationRequests/new', { ...request, displayName: 'Someone Else' })
  assert.equal(await store.decideVerificationRequest('new', 'staff', 'approved', 3), null)
  rows.set('identityVerificationRequests/new', request)
  await store.decideVerificationRequest('new', 'staff', 'approved', 4)
  assert.equal(rows.get('profiles/new').photoVerified, true)
  assert.equal((await store.saveProfile('new', { ...name, lastName: 'Other' }, 5)).nameLocked, true)
  assert.equal((await store.saveProfile('new', name, 6)).photoVerified, true)
  rows.set('profiles/old', { displayName: 'Kai' })
  rows.set('accountSetup/old', { birthDate: dob })
  await store.saveProfile('old', name, 7)
  assert.equal(rows.get('profiles/old').birthDate, dob)
  assert.equal(rows.get('profiles/old').photoVerified, false)
  assert.equal(rows.get('accountSetup/old').birthDate, dob)
})

test('an interrupted preview write removes only unreferenced new photos', async () => {
  for (const method of ['createProfile', 'saveProfile']) {
    for (const live of ['old','new']) {
      const removed = []
      const provider = { upload: async () => 'new', remove: async id => removed.push(id) }
      const store = createAccountStore({
        collection: () => ({ doc: () => ({ get: async () => ({ data: () => ({ photoId: live }) }) }) }),
        runTransaction: async () => { throw new Error('interrupted') },
      }, () => provider)
      await assert.rejects(store[method]('example', { photo: 'fixture' }, 1, 2), /interrupted/)
      assert.deepEqual(removed, live === 'old' ? ['new'] : [])
    }
  }
})
