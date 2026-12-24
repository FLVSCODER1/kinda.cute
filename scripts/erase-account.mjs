// Operator-only. Use a trusted maintenance window with client writes paused.
import { pathToFileURL } from 'node:url'
import { previewPhotos } from '../server/cloudinary.mjs'

export async function erase({ db, auth }, uid, version, apply = false, photos = previewPhotos) {
  if (!/^[\w-]{1,128}$/.test(uid ?? '') || !/^[a-f0-9-]{36}$/.test(version ?? '')) {
    throw new Error('Provide the student UID and deletion request version.')
  }
  const ref = name => db.collection(name).doc(uid)
  const request = db.collection('privacyCases').doc(uid + '-deletion')
  const check = row => {
    if (row?.owner !== uid || row.kind !== 'deletion' || row.version !== version ||
        !['open','escalated','erasing'].includes(row.state)) throw new Error('Request unavailable or changed.')
  }
  const row = (await request.get()).data()
  check(row)
  const user = await auth.getUser(uid)
  if (!user.emailVerified || !/^[^@\s]+@student\.allenisd\.org$/i.test(user.email) ||
      user.customClaims?.verificationReviewer || user.customClaims?.safetyReviewer ||
      (user.disabled && row.state !== 'erasing')) throw new Error('Manual eligibility check required.')
  const draft = (await ref('previewPhotoDrafts').get()).data()
  const provider = draft?.photoId && photos(uid)
  if (draft?.photoId && !provider) throw new Error('Preview storage unavailable.')
  if (!apply) return 'Dry run passed. No changes made.'
  await db.runTransaction(async tx => {
    check((await tx.get(request)).data())
    tx.update(request, { state: 'erasing' })
  })
  await auth.updateUser(uid, { disabled: true })
  await auth.revokeRefreshTokens(uid)
  if (provider) await provider.remove(draft.photoId)
  const batch = db.batch()
  for (const name of ['profiles','previewPhotoDrafts','accountSetup','identityVerificationChallenges',
    'identityVerificationRequests','enrollmentReviews','verifiedEligibility','discoverableProfiles','notificationSettings']) {
    batch.delete(ref(name))
  }
  for (const index of ['0','1','2']) {
    batch.delete(ref('identityVerificationRequests').collection('identityVerificationRequests').doc(index))
    batch.delete(ref('enrollmentReviews').collection('enrollmentReviewEvidence').doc(index))
  }
  for (const kind of ['privacy','support','appeal','safety']) {
    batch.delete(db.collection('privacyCases').doc(uid + '-' + kind))
  }
  await batch.commit()
  await auth.deleteUser(uid)
  await request.delete()
  return 'Account and primary records removed. Check operational retention separately.'
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const { getFirebaseAccountService } = await import('../server/firebase-admin.mjs')
    const [uid, version, flag] = process.argv.slice(2)
    const apply = flag === '--erase' && process.env.CONFIRM_ERASURE_PROJECT === process.env.FIREBASE_PROJECT_ID
    if (flag && !apply) throw new Error()
    console.log(await erase(getFirebaseAccountService(), uid, version, apply))
  } catch {
    console.error('Erasure not confirmed. Inspect request, storage and Auth state before retrying.')
    process.exitCode = 1
  }
}
