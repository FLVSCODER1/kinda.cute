import { randomUUID } from 'node:crypto'
import { notificationPreferences } from './notifications.mjs'
import { previewPhotos } from './cloudinary.mjs'

export const caseKinds = ['safety', 'privacy', 'appeal', 'deletion', 'support']
const day = 86400000
const marker = (db, uid) => db.collection('accountClosures').doc(uid)

// Read in the same transaction as the write, so an earlier in-flight request
// cannot recreate an erased account after Firestore retries a conflict.
export async function ensureWritable(tx, db, uid) {
  if ((await tx.get(marker(db, uid))).data()) throw new Error('Account closed.')
}

export class ChangesPaused extends Error {
  constructor() {
    super('Changes are paused. Open Settings → Account security to manage the pause.')
  }
}

export async function ensureChangesAllowed(tx, db, uid, now) {
  await ensureWritable(tx, db, uid)
  const [personal, staff] = await Promise.all(['changePauses','staffHolds'].map(name => tx.get(db.collection(name).doc(uid))))
  const hold = personal.data()
  if (staff.data()?.until > now) throw new ChangesPaused()
  if (hold && (!Number.isSafeInteger(hold.until) || hold.until > now)) throw new ChangesPaused()
}

export function recentlyAuthenticated(claims, now) {
  const seconds = claims.auth_time
  return Number.isSafeInteger(seconds) && seconds > 0 &&
    seconds * 1000 <= now && now - seconds * 1000 < 300000
}

export function publicCase(row) {
  const { kind, state, created, updated, reply, topic } = row
  return { kind, state, created, ...(updated ? { updated } : {}),
    ...(reply ? { reply } : {}), ...(topic ? { topic } : {}) }
}

export async function exportAccount({ db, store }, actor, now) {
  const { uid, email } = actor
  const ref = name => db.collection(name).doc(uid)
  const [profile, snapshots] = await Promise.all([
    store.getProfile(uid),
    db.getAll(ref('notificationSettings'), ref('identityVerificationRequests'), ref('enrollmentReviews'), ref('privacyReceipts'),
      ...caseKinds.map(kind => db.collection('privacyCases').doc(uid + '-' + kind))),
  ])
  const [settings, identity, school, receipts, ...cases] = snapshots.map(s => s.data())
  const fields = ['displayName', 'firstName', 'lastName', 'birthDate', 'bio', 'interests',
    'photo', 'prompts', 'card', 'discoverable', 'createdAt', 'updatedAt']
  return {
    acknowledgments: receipts?.history || [],
    exportedAt: new Date(now).toISOString(), email,
    profile: profile ? Object.fromEntries(fields.filter(k => Object.hasOwn(profile, k)).map(k => [k, profile[k]])) : null,
    preferences: notificationPreferences(settings),
    reviewStatus: { identity: identity?.status ?? null, enrollment: school?.status ?? null },
    requests: cases.filter(row => row?.owner === uid && (!row.expiresAt || row.updated + 30 * day > now)).map(publicCase),
  }
}

// A failed operation leaves a durable lock for operator reconciliation. Only
// successful closures expire, well after existing Firebase tokens have expired.
export async function eraseOwnAccount({ db, auth }, actor, now) {
  const { uid, user } = actor
  if (user.customClaims?.verificationReviewer || user.customClaims?.safetyReviewer) return 'manual'
  const lock = marker(db, uid)
  const ref = name => db.collection(name).doc(uid)
  const request = kind => db.collection('privacyCases').doc(uid + '-' + kind)
  const id = randomUUID()
  const outcome = await db.runTransaction(async tx => {
    const [current, draft, safety, deletion] = await tx.getAll(lock, ref('previewPhotoDrafts'),
      request('safety'), request('deletion'))
    if (current.data() || deletion.data()?.state === 'erasing') return 'pending'
    if (draft.data()?.photoId || previewPhotos(uid) ||
        (safety.data() && safety.data().state !== 'reviewed') || deletion.data()?.state === 'escalated') return 'manual'
    tx.set(lock, { id, started: now, state: 'erasing' })
    tx.set(request('deletion'), { owner: uid, kind: 'deletion', version: id, state: 'erasing', created: now })
    return 'locked'
  })
  if (outcome !== 'locked') return outcome
  try {
    await auth.updateUser(uid, { disabled: true })
    if (user.metadata?.creationTime) {
      await db.runTransaction(async tx => {
        const current = (await tx.get(lock)).data()
        if (current?.state !== 'erasing' || current.id !== id) throw new Error('Closure changed')
        tx.update(lock, { retry: true, createdAt: user.metadata.creationTime })
      })
    }
    await auth.revokeRefreshTokens(uid)
    await removePrimaryRecords(db, uid)
    await auth.deleteUser(uid)
    await finishClosure(db, uid, id, now)
    return 'deleted'
  } catch {
    return 'pending'
  }
}

export async function removePrimaryRecords(db, uid) {
  const ref = name => db.collection(name).doc(uid)
  const batch = db.batch()
  for (const name of ['profiles','previewPhotoDrafts','accountSetup','identityVerificationChallenges',
    'identityVerificationRequests','enrollmentReviews','verifiedEligibility','discoverableProfiles','notificationSettings','changePauses','appSessions','privacyReceipts','staffHolds']) {
    batch.delete(ref(name))
  }
  for (const index of ['0','1','2']) {
    batch.delete(ref('identityVerificationRequests').collection('identityVerificationRequests').doc(index))
    batch.delete(ref('enrollmentReviews').collection('enrollmentReviewEvidence').doc(index))
  }
  for (const kind of caseKinds.filter(k => k !== 'deletion')) {
    batch.delete(db.collection('privacyCases').doc(uid + '-' + kind))
  }
  await batch.commit()
}

export async function finishClosure(db, uid, id, now) {
  const batch = db.batch()
  batch.delete(db.collection('privacyCases').doc(uid + '-deletion'))
  batch.set(marker(db, uid), { state: 'closed', id, expiresAt: new Date(now + day) })
  await batch.commit()
}
