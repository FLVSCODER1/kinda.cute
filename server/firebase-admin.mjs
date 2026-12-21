import { cert, getApps, initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { getFirestore } from 'firebase-admin/firestore'
import { previewPhotos } from './cloudinary.mjs'

function getAdminApp() {
  const existing = getApps().find(app => app.name === 'kinda-backend')
  if (existing) return existing

  const projectId = process.env.FIREBASE_PROJECT_ID
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL
  const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, '\n')
  if (!projectId || !clientEmail || !privateKey) {
    throw new Error('Firebase Admin credentials are not configured.')
  }

  return initializeApp({
    credential: cert({ projectId, clientEmail, privateKey }),
    projectId,
  }, 'kinda-backend')
}

export function getFirebaseAccountService() {
  const app = getAdminApp()
  const db = getFirestore(app)
  const auth = getAuth(app)

  const profileRef = (uid, photos) =>
    db.collection(photos ? 'previewPhotoDrafts' : 'profiles').doc(uid)
  const rateRef = uid => db.collection('backendRateLimits').doc(uid)

  const store = {
    async getProfile(uid) {
      const photos = previewPhotos(uid)
      const snapshot = await profileRef(uid, photos).get()
      if (!snapshot.exists) return null
      const draft = snapshot.data()
      if (!photos) return draft
      const { photoId, ...fields } = draft
      return { ...fields, photo: await photos.read(photoId) }
    },

    async consumeRateLimit(uid, now, limit, windowMs) {
      const ref = rateRef(uid)
      return db.runTransaction(async transaction => {
        const snapshot = await transaction.get(ref)
        const current = snapshot.data()
        if (current && (!Number.isSafeInteger(current.windowStartedAt) ||
            !Number.isSafeInteger(current.count) || current.count < 1)) {
          throw new Error('Invalid rate limit record.')
        }
        const freshWindow = !current || now - current.windowStartedAt >= windowMs ||
          now < current.windowStartedAt
        const count = freshWindow ? 1 : current.count + 1
        if (count > limit) return false
        transaction.set(ref, {
          windowStartedAt: freshWindow ? now : current.windowStartedAt,
          count,
          expiresAt: new Date(now + windowMs * 2),
        })
        return true
      })
    },

    async saveProfile(uid, value, now) {
      const photos = previewPhotos(uid)
      const profile = profileRef(uid, photos)
      const { photo, ...fields } = value
      const stored = photos ? { ...fields, photoId: await photos.upload(photo) } : value
      const { document, previous } = await db.runTransaction(async transaction => {
        const existing = await transaction.get(profile)
        const document = {
          ...stored,
          status: 'private',
          updatedAt: now,
          createdAt: existing.data()?.createdAt ?? now,
        }
        transaction.set(profile, document)
        return { document, previous: existing.data()?.photoId }
      })
      if (!photos) return document
      if (previous && previous !== stored.photoId) {
        await photos.remove(previous).catch(() => console.warn('Preview photo cleanup required.'))
      }
      return { ...value, status: document.status, updatedAt: document.updatedAt }
    },
  }

  return { auth, store }
}
