import { eraseOwnAccount } from '../server/privacy-controls.mjs'
import { bindSessionStore, registerSession } from '../server/session-ledger.mjs'
// No production fallback. Run only against a disposable, loopback emulator.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { Firestore } from 'firebase-admin/firestore'
import { retentionHandler } from '../api/retention.mjs'
import { privacyHandler } from '../api/privacy.mjs'
import { createAccountStore } from '../server/firebase-admin.mjs'

const host = '127.0.0.1:8818'
const projectId = 'demo-kinda-privacy'
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, host)
const db = new Firestore({ projectId, host, ssl: false })
const store = createAccountStore(db)
const prefix = randomUUID()
const uid = prefix + '-student'
const staff = prefix + '-staff'
const revoked = new Set()
const studentEmail = 'example@student.allenisd.org'
const claimsFor = id => ({
  uid: id, email: id === staff ? 'staff@example.invalid' : studentEmail,
  verificationReviewer: id === staff, safetyReviewer: id === staff,
  email_verified: true, exp: Math.floor(Date.now()/1000) + 3600, auth_time: Math.floor(Date.now() / 1000),
})
const auth = {
  verifyIdToken(token) {
    assert.ok([uid,staff].includes(token))
    return claimsFor(token)
  },
  getUser(id) {
    return { email: claimsFor(id).email, emailVerified: true, customClaims: claimsFor(id) }
  },
  updateUser(id, settings) { assert.equal(id, uid); assert.equal(settings.disabled, true) },
  revokeRefreshTokens(id) { revoked.add(id) },
  deleteUser(id) { assert.equal(id, uid); assert.ok(revoked.has(id)) },
}
bindSessionStore(auth, db)
const handler = privacyHandler(() => ({ db, auth, store }))
async function call(id, body, expected = 200) {
  const response = {
    setHeader() {}, status(code) { this.code = code; return this },
    json(data) { this.data = data },
  }
  await handler({ method: body ? 'POST' : 'GET', body, headers: {
    authorization: 'Bearer ' + id, host: 'test.invalid', origin: 'https://test.invalid',
    'sec-fetch-site': 'same-origin', 'content-type': 'application/json',
    'x-confirm-erasure': 'DELETE',
  } }, response)
  assert.equal(response.code, expected, JSON.stringify(response.data))
  return response.data
}
try {
  const profile = db.collection('profiles').doc(uid)
  await profile.set({ displayName: 'Example', internal: 'excluded', birthDate: 1 })
  const direct = await fetch('http://' + host + '/v1/projects/' + projectId +
    '/databases/(default)/documents/profiles/' + uid)
  assert.equal(direct.status, 403)
  const evidence = db.collection('enrollmentReviews').doc(uid)
  const chunk = evidence.collection('enrollmentReviewEvidence').doc('0')
  await evidence.set({ status: 'pending' })
  await chunk.set({ segment: 'fixture' })
  assert.equal((await call(uid, { action: 'withdraw' })).withdrawn, 1)
  assert.equal((await chunk.get()).exists, false)
  await evidence.set({ status: 'pending', expiresAt: Date.now() - 1000 })
  await chunk.set({ segment: 'expired-fixture' })
  const interrupted = prefix + '-recovery'
  const target = db.collection('profiles').doc(interrupted)
  await target.set({ displayName: 'Recovery fixture' })
  const synthetic = { metadata: { creationTime: new Date(Date.now() - 86400000).toUTCString() },
    email: studentEmail, disabled: false }
  let interruptedOnce = false, recovered = false
  const recoveryAuth = {
    getUser(id) { assert.equal(id, interrupted); return synthetic },
    updateUser(id, patch) { assert.equal(id, interrupted); Object.assign(synthetic, patch) },
    revokeRefreshTokens(id) {
      assert.equal(id, interrupted)
      if (!interruptedOnce) {
        interruptedOnce = true
        throw new Error('Simulated Auth interruption')
      }
    },
    deleteUser(id) { assert.equal(id, interrupted); recovered = true },
  }
  assert.equal(await eraseOwnAccount({ db, auth: recoveryAuth },
    { uid: interrupted, user: synthetic }, Date.now() - 1000000), 'pending')
  assert.ok(interruptedOnce && synthetic.disabled)
  for (const mode of ['dry-run', 'apply']) {
    const secret = randomUUID()
    const job = retentionHandler({ database: async () => db, authentication: async () => recoveryAuth, env: {
      RETRY_CONFIRMED_CLOSURES: '1',
      VERCEL_ENV: 'production', VERCEL_GIT_COMMIT_REF: 'main', RETENTION_MODE: mode,
      FIREBASE_PROJECT_ID: projectId, CONFIRM_RETENTION_PROJECT: projectId, CRON_SECRET: secret,
    } })
    await job({ method: 'GET', headers: { authorization: 'Bearer ' + secret } }, {
      setHeader() {}, status(code) { assert.equal(code, 200); return this },
      json(result) { assert.equal(result.status, 'complete') },
    })
    const status = await call(staff, { action: 'maintenance' })
    assert.equal(status.mode, mode)
    assert.equal(status.integrity.mismatches, 0)
    assert.equal(recovered, mode === 'apply')
    assert.equal((await target.get()).exists, mode === 'dry-run')
    if (mode === 'apply') assert.equal(status.recovery.completed, 1)
    else assert.ok(status.closures.stalled >= 1)
    assert.ok((await profile.get()).exists)
    assert.equal(status.state, 'complete')
    assert.ok(status.records >= 1)
    assert.equal(status.run, undefined)
    assert.equal((await chunk.get()).exists, mode === 'dry-run')
  }
  assert.equal((await chunk.get()).exists, false)
  const pause = await call(uid, { action: 'pause-changes' })
  assert.ok(pause.pausedUntil > Date.now())
  await assert.rejects(store.saveProfile(uid, { displayName: 'Blocked' }, Date.now()), /Changes are paused/)
  await assert.rejects(store.createVerificationChallenge(uid, {}, Date.now()), /Changes are paused/)
  assert.equal((await call(uid, { action: 'withdraw' })).withdrawn, 0)
  assert.equal((await call(uid, { action: 'resume-changes' })).pausedUntil, null)
  const prefs = (await call(uid)).preferences
  await call(uid, { preferences: { ...prefs, muteAll: true } })
  assert.equal((await call(uid)).preferences.muteAll, true)
  await call(uid, { kind: 'appeal', topic: 'Photo decision' })
  const queue = await call(staff)
  const item = queue.requests.find(row => row.uid === uid)
  assert.ok(item)
  await call(staff, { action: 'claim', id: item.id, version: item.version })
  const claimed = (await call(staff)).requests.find(row => row.id === item.id)
  assert.equal(claimed.assignment, 'mine')
  const decision = { id: item.id, action: 'reviewed', version: claimed.version, reply: 'unchanged' }
  await call(staff, decision)
  await call(staff, decision, 409)
  assert.match((await call(uid)).requests[0].reply, /original decision/)
  const resolved = (await call(staff, { action: 'resolved' })).requests.find(row => row.id === item.id)
  assert.deepEqual(resolved.events.map(entry => entry.action), ['opened','claim','reviewed'])
  // Exercise Firestore's actual cursor semantics with a full page and overflow.
  const extra = Array.from({ length: 103 }, (_, i) => db.collection('privacyCases').doc(prefix + '-' + i))
  const populate = db.batch()
  for (const ref of extra) populate.set(ref, {
    owner: uid, kind: 'support', state: 'open', created: Date.now(), version: randomUUID(),
  })
  await populate.commit()
  try {
    const first = await call(staff)
    assert.equal(first.requests.length, 100)
    assert.ok(first.next)
    const second = await call(staff, { action: 'page', after: first.next })
    const all = new Set([...first.requests, ...second.requests].map(item => item.id))
    for (const ref of extra) assert.ok(all.has(ref.id))
  } finally {
    const clear = db.batch()
    for (const ref of extra) clear.delete(ref)
    await clear.commit()
  }
  const history = await call(staff, { action: 'history' })
  assert.ok(history.entries.some(row => row.actor === staff && row.action === 'reviewed'))
  assert.ok(!JSON.stringify(history).includes(uid))
  const other = await registerSession(auth, claimsFor(uid), randomUUID())
  const activity = await call(uid)
  assert.equal(activity.sessions.filter(row => row.current).length, 1)
  assert.ok(activity.sessions.some(row => row.id === other))
  assert.equal((await call(uid, { action: 'end-session', session: other })).status, 'ended')
  await call(uid, { action: 'acknowledge', version: '1' })
  const { account } = await call(uid, { action: 'export' })
  assert.equal(account.acknowledgments[0].version, '1')
  assert.equal(account.profile.displayName, 'Example')
  assert.equal(account.profile.internal, undefined)
  assert.equal((await call(uid, { action: 'erase' })).status, 'deleted')
  assert.equal((await profile.get()).exists, false)
  for (const name of ['privacyReceipts','appSessions']) assert.equal((await db.collection(name).doc(uid).get()).exists, false)
  await assert.rejects(store.createProfile(uid, { displayName: 'Late' }, 1, Date.now()), /Account closed/)
  assert.equal((await profile.get()).exists, false)
  console.log('Emulator passed · rules, retention, interrupted closure retry, sessions, acknowledgments, withdrawal, preferences, pagination, ticket, stale decision, audit, export, deletion and late write')
} finally {
  await db.terminate()
}
