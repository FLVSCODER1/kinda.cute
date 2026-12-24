// Operator-only. Use a trusted maintenance window with client writes paused.
import { finishClosure, removePrimaryRecords } from '../server/privacy-controls.mjs'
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
  const lock = ref('accountClosures')
  const user = await auth.getUser(uid).catch(async error => {
    if (error.code !== 'auth/user-not-found' || row.state !== 'erasing') throw error
    const closure = (await lock.get()).data()
    if (closure?.id !== version || closure.state !== 'erasing') throw error
    return null
  })
  if (!user) {
    if (!apply) return 'Auth already removed. Closure reconciliation available.'
    await finishClosure(db, uid, version, Date.now())
    return 'Reconciled the interrupted closure.'
  }
  if (!user.emailVerified || !/^[^@\s]+@student\.allenisd\.org$/i.test(user.email) ||
      user.customClaims?.verificationReviewer || user.customClaims?.safetyReviewer ||
      (user.disabled && row.state !== 'erasing')) throw new Error('Manual eligibility check required.')
  const draft = (await ref('previewPhotoDrafts').get()).data()
  const provider = draft?.photoId && photos(uid)
  if (draft?.photoId && !provider) throw new Error('Preview storage unavailable.')
  if (!apply) return 'Dry run passed. No changes made.'
  await db.runTransaction(async tx => {
    check((await tx.get(request)).data())
    const existing = (await tx.get(lock)).data()
    const safety = (await tx.get(db.collection('privacyCases').doc(uid + '-safety'))).data()
    if (safety && safety.state !== 'reviewed') throw new Error('Resolve the active safety case first.')
    if (existing && (existing.id !== version || existing.state !== 'erasing')) throw new Error('Lock changed.')
    tx.set(lock, { id: version, started: Date.now(), state: 'erasing' })
    tx.update(request, { state: 'erasing' })
  })
  await auth.updateUser(uid, { disabled: true })
  await auth.revokeRefreshTokens(uid)
  if (provider) await provider.remove(draft.photoId)
  await removePrimaryRecords(db, uid)
  await auth.deleteUser(uid)
  await finishClosure(db, uid, version, Date.now())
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
