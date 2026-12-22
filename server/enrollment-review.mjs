import { createHash, randomUUID } from 'node:crypto'
import { eligibility } from '../src/eligibility.mjs'
import { currentFirebaseIdentity, isVerificationReviewer } from './firebase-identity.mjs'

const day = 86_400_000
const student = email => /^[^@\s]+@student\.allenisd\.org$/u.test(email)

const checks = ['name', 'email', 'birthday', 'campus', 'active', 'graduation']
const binding = (profile, email) => createHash('sha256')
  .update(JSON.stringify([profile.firstName, profile.lastName, profile.birthDate, email])).digest('hex')

export function manualEvidence(input, profile, now, policy) {
  const { confirmations, graduationYear } = input
  if (!Array.isArray(confirmations) || confirmations.length !== checks.length ||
      !checks.every(key => confirmations.includes(key)) ||
      !Number.isInteger(graduationYear)) return null
  const graduationAt = policy.graduationDates[graduationYear]
  if (!Number.isSafeInteger(graduationAt) || new Date(graduationAt).getUTCFullYear() !== graduationYear) return null
  const evidence = {
    birthDate: profile.birthDate, ageVerified: true, currentStudent: true, campus: 'allen-high',
    suspended: false, reviewRequired: false, emailVerified: true, emailDomain: 'student.allenisd.org',
    verifiedAt: now, graduationAt, recheckAt: Math.min(now + 90 * day, graduationAt, policy.validUntil),
  }
  return eligibility(evidence, now) === 'review' ? evidence : null
}

export function enrollmentWorkflow({ auth, db, store, policy, clock = Date.now }) {
  const ref = (name, uid) => db.collection(name).doc(uid)
  const queue = db.collection('enrollmentReviews')
  return async (token, input) => {
    if (!Number.isSafeInteger(policy?.validUntil) || policy.validUntil <= clock()) return null
    const actor = await currentFirebaseIdentity(auth, token)
    const { uid, email } = actor
    if (!await store.consumeRateLimit('enrollment-' + uid, clock(), 30, 60_000)) return null
    const staff = isVerificationReviewer(actor) && !student(email)
    if (staff && !policy.reviewerUids.includes(uid)) return null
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
      if (review?.retryAfter > now) return { status: 'cooldown' }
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
        tx.set(queue.doc(uid), { status: 'pending', requestId: randomUUID(), binding: binding(profile, email), expiresAt: now + 7 * day })
        return { status: 'pending' }
      })
    }
    const { uid: subject, requestId } = input
    const actions = { inspect: 3, approve: 6, decline: 4 }
    if (!Object.hasOwn(actions, input.action) || Object.keys(input).length !== actions[input.action] ||
        typeof subject !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/u.test(subject) ||
        subject === uid || typeof requestId !== 'string' || !requestId) return null
    const pending = row => row?.status === 'pending' && row.requestId === requestId && row.expiresAt > clock()
    if (!pending((await queue.doc(subject).get()).data())) return null
    const account = await auth.getUser(subject)
    if (account.disabled || !account.emailVerified || !student(account.email)) return null
    return db.runTransaction(async tx => {
      const row = (await tx.get(queue.doc(subject))).data()
      const profile = (await tx.get(ref('profiles', subject))).data()
      const identity = (await tx.get(ref('identityVerificationRequests', subject))).data()
      const evidenceRef = ref('verifiedEligibility', subject)
      const previous = (await tx.get(evidenceRef)).data()
      if (!pending(row) || identity?.status !== 'approved' ||
          (previous && (previous.suspended !== false || previous.reviewRequired !== false))) return null
      const now = clock()
      if (!profile || row.binding !== binding(profile, account.email) || now >= policy.validUntil) return null
      if (input.action === 'inspect') {
        const ticket = randomUUID()
        tx.update(queue.doc(subject), { ticket, openedBy: uid, openedAt: now })
        return {
          ticket, firstName: profile.firstName, lastName: profile.lastName,
          email: account.email, birthDate: profile.birthDate,
          years: Object.keys(policy.graduationDates).filter(year => policy.graduationDates[year] > now),
        }
      }
      if (!row.ticket || row.ticket !== input.ticket || row.openedBy !== uid ||
          now - row.openedAt >= 5 * 60_000) return null
      const evidence = input.action === 'approve' ? manualEvidence(input, profile, now, policy) : null
      if (!evidence && input.action !== 'decline') return null
      const status = evidence ? 'verified' : 'unconfirmed'
      tx.set(queue.doc(subject), {
        status, reviewedBy: uid, reviewedAt: now, method: 'manual-school-record',
        ...(evidence ? {} : { retryAfter: now + day }),
      })
      if (evidence) tx.set(evidenceRef, evidence)
      else if (previous) tx.update(evidenceRef, { recheckAt: now })
      return { status }
    })
  }
}
