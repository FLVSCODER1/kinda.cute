import { cert, getApps, initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { getFirestore } from 'firebase-admin/firestore'
import { eligibleAccount } from './account-eligibility.mjs'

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

  const eligibilityRef = uid => db.collection('accountEligibility').doc(uid)
  const profileRef = uid => db.collection('profiles').doc(uid)
  const rateRef = uid => db.collection('backendRateLimits').doc(uid)

  const store = {
    async getEligibility(uid) {
      const snapshot = await eligibilityRef(uid).get()
      return snapshot.exists ? snapshot.data() : null
    },

    async getProfile(uid, now) {
      const profile = profileRef(uid)
      const eligibility = eligibilityRef(uid)
      return db.runTransaction(async transaction => {
        const [verification, snapshot] = await Promise.all([
          transaction.get(eligibility),
          transaction.get(profile),
        ])
        if (!eligibleAccount(verification.data(), now) || !snapshot.exists) return null
        return snapshot.data()
      })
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

    async saveDraft(uid, value, now) {
      const profile = profileRef(uid)
      const eligibility = eligibilityRef(uid)
      return db.runTransaction(async transaction => {
        const verification = await transaction.get(eligibility)
        const verified = verification.data()
        if (!eligibleAccount(verified, now)) return null
        const existing = await transaction.get(profile)
        const document = {
          ...value,
          status: 'draft',
          updatedAt: now,
          ...(existing.exists ? {} : { createdAt: now }),
        }
        transaction.set(profile, document)
        return document
      })
    },
  }

  return { auth, store }
}
