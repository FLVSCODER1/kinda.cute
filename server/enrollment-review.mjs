import { randomUUID } from 'node:crypto'
import { eligibility } from '../src/eligibility.mjs'
import { currentFirebaseIdentity, isVerificationReviewer } from './firebase-identity.mjs'

const day = 86_400_000
const student = email => /^[^@\s]+@student\.allenisd\.org$/u.test(email)

// Only the server-side school connector supplies evidence. A reviewer's
// action requests a fresh comparison; it can never override a mismatch.
export function compareEnrollment(source, profile, email, now) {
  if (!source || !profile?.firstName || !profile.lastName ||
      source.email !== email || !student(email) ||
      source.firstName !== profile.firstName || source.lastName !== profile.lastName ||
      !Number.isSafeInteger(source.birthDate) || source.birthDate !== profile.birthDate ||
      !Number.isSafeInteger(source.checkedAt) || source.checkedAt > now ||
      now - source.checkedAt > 5 * 60_000 ||
      !Number.isSafeInteger(source.validUntil) || !Number.isSafeInteger(source.graduationAt)) return null
  const evidence = {
    birthDate: source.birthDate, ageVerified: source.ageVerified,
    currentStudent: source.currentStudent, campus: source.campus,
    suspended: source.suspended, reviewRequired: source.reviewRequired,
    emailVerified: true, emailDomain: 'student.allenisd.org',
    verifiedAt: source.checkedAt, graduationAt: source.graduationAt,
    recheckAt: Math.min(source.checkedAt + 90 * day, source.validUntil, source.graduationAt),
  }
  return eligibility(evidence, now) === 'review' ? evidence : null
}

export function enrollmentWorkflow({ auth, db, store, lookup, clock = Date.now }) {
  const ref = (name, uid) => db.collection(name).doc(uid)
  const queue = db.collection('enrollmentReviews')
  return async (token, input) => {
    const actor = await currentFirebaseIdentity(auth, token)
    const { uid, email } = actor
    if (!await store.consumeRateLimit('enrollment-' + uid, clock(), 30, 60_000)) return null
    const staff = isVerificationReviewer(actor) && !student(email)
    if (!staff && (!student(email) || isVerificationReviewer(actor))) return null
    if (!input && staff) {
      const rows = await queue.where('expiresAt', '>', clock()).limit(20).get()
      return { requests: rows.docs.map(doc => ({ uid: doc.id, requestId: doc.data().requestId })) }
    }
    if (!input) {
      const review = (await queue.doc(uid).get()).data()
      const now = clock()
      if (review?.expiresAt > now) return { status: 'pending' }
      const evidence = (await ref('verifiedEligibility', uid).get()).data()
      if (eligibility(evidence, now) === 'review') return { status: 'verified' }
      return { status: review?.status === 'unconfirmed' ? 'unconfirmed' : 'available' }
    }
    if (!staff) {
      if (input.action !== 'request' || Object.keys(input).length !== 1) return null
      return db.runTransaction(async tx => {
        const now = clock()
        const row = (await tx.get(queue.doc(uid))).data()
        const identity = (await tx.get(ref('identityVerificationRequests', uid))).data()
        const profile = (await tx.get(ref('profiles', uid))).data()
        const evidence = (await tx.get(ref('verifiedEligibility', uid))).data()
        if (row?.expiresAt > now || row?.retryAfter > now ||
            eligibility(evidence, now) === 'review' || identity?.status !== 'approved' ||
            !profile?.firstName || !profile.lastName || !profile.birthDate) return null
        tx.set(queue.doc(uid), { status: 'pending', requestId: randomUUID(), expiresAt: now + 7 * day })
        return { status: 'pending' }
      })
    }
    const { uid: subject, requestId } = input
    if (input.action !== 'check' || Object.keys(input).length !== 3 ||
        typeof subject !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/u.test(subject) ||
        subject === uid || typeof requestId !== 'string' || !requestId) return null
    const pending = row => row?.status === 'pending' && row.requestId === requestId && row.expiresAt > clock()
    if (!pending((await queue.doc(subject).get()).data())) return null
    const account = await auth.getUser(subject)
    if (account.disabled || !account.emailVerified || !student(account.email)) return null
    const source = await lookup(account.email)
    return db.runTransaction(async tx => {
      const row = (await tx.get(queue.doc(subject))).data()
      const profile = (await tx.get(ref('profiles', subject))).data()
      const identity = (await tx.get(ref('identityVerificationRequests', subject))).data()
      const evidenceRef = ref('verifiedEligibility', subject)
      const previous = (await tx.get(evidenceRef)).data()
      if (!pending(row) || identity?.status !== 'approved' ||
          (previous && (previous.suspended !== false || previous.reviewRequired !== false))) return null
      const now = clock()
      const evidence = compareEnrollment(source, profile, account.email, now)
      const status = evidence ? 'verified' : 'unconfirmed'
      tx.set(queue.doc(subject), { status, reviewedBy: uid, reviewedAt: now, retryAfter: now + day })
      if (evidence) tx.set(evidenceRef, evidence)
      else if (previous) tx.update(evidenceRef, { reviewRequired: true })
      return { status }
    })
  }
}
