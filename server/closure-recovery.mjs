import { previewPhotos } from './cloudinary.mjs'
import { removePrimaryRecords, finishClosure } from './privacy-controls.mjs'

// Never infer deletion permission from a support ticket. Only a durable marker
// created after explicit self-service confirmation and Auth disablement qualifies.
export async function recoverClosures(db, auth, now) {
  const pending = await db.collection('accountClosures').where('retry', '==', true).limit(10).get()
  const result = { completed: 0, blocked: 0, failed: 0, capped: pending.docs.length === 10 }
  for (const doc of pending.docs) {
    const uid = doc.id
    try {
      const lock = doc.data()
      if (!Number.isSafeInteger(lock.started) || now - lock.started < 900000) continue
      if (!/^[\w-]{1,128}$/.test(uid) || !Number.isFinite(Date.parse(lock.createdAt)) ||
          !lock.id || previewPhotos(uid)) { result.blocked++; continue }
      const user = await auth.getUser(uid)
      if (user.disabled !== true || user.metadata?.creationTime !== lock.createdAt ||
          !/^[^@\s]+@student\.allenisd\.org$/i.test(user.email) ||
          user.customClaims?.verificationReviewer || user.customClaims?.safetyReviewer) {
        result.blocked++
        continue
      }
      const claimed = await db.runTransaction(async tx => {
        const [current, deletion, safety, draft] = (await tx.getAll(doc.ref,
          db.collection('privacyCases').doc(uid + '-deletion'),
          db.collection('privacyCases').doc(uid + '-safety'),
          db.collection('previewPhotoDrafts').doc(uid))).map(snapshot => snapshot.data())
        if (!current?.retry || current.state !== 'erasing' || current.id !== lock.id ||
            current.createdAt !== lock.createdAt || current.retryAfter > now || (current.attempts || 0) >= 3 ||
            deletion?.owner !== uid || deletion.kind !== 'deletion' || deletion.state !== 'erasing' ||
            deletion.version !== lock.id || draft?.photoId || (safety && safety.state !== 'reviewed')) return false
        tx.update(doc.ref, { attempts: (current.attempts || 0) + 1, retryAfter: now + 3600000 })
        return true
      })
      if (!claimed) { result.blocked++; continue }
      await auth.revokeRefreshTokens(uid)
      await removePrimaryRecords(db, uid)
      await auth.deleteUser(uid)
      await finishClosure(db, uid, lock.id, now)
      result.completed++
    } catch {
      result.failed++
    }
  }
  return result
}
