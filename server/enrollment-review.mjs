import { ensureWritable, ensureChangesAllowed } from './privacy-controls.mjs'
import { createHash, randomUUID } from 'node:crypto'
import { eligibility } from '../src/eligibility.mjs'
import { currentFirebaseIdentity, isVerificationReviewer } from './firebase-identity.mjs'

const day = 86_400_000
const student = email => /^[^@\s]+@student\.allenisd\.org$/u.test(email)

const checks = ['name', 'email', 'birthday', 'campus', 'active', 'graduation']
const imageTypes = new Set(['image/jpeg', 'image/png', 'image/webp'])
const maxEvidenceBytes = 1_500_000

export function enrollmentPolicyFromEnvironment(env = process.env) {
  try {
    const reviewerUids = (env.SCHOOL_REVIEWER_UIDS || '').split(',').map(value => value.trim()).filter(Boolean)
    const graduationDates = JSON.parse(env.SCHOOL_GRADUATION_DATES || '{}')
    const validUntil = Number(env.SCHOOL_REVIEW_POLICY_VALID_UNTIL)
    if (!reviewerUids.length || !Number.isSafeInteger(validUntil) ||
        !graduationDates || typeof graduationDates !== 'object' || Array.isArray(graduationDates)) return null
    return { reviewerUids, graduationDates, validUntil }
  } catch { return null }
}

function parseScreenshot(value) {
  if (!value || typeof value !== 'object' || !imageTypes.has(value.mime) ||
      typeof value.data !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/u.test(value.data) ||
      value.data.length > Math.ceil(maxEvidenceBytes * 4 / 3) + 8) return null
  const bytes = Buffer.from(value.data, 'base64')
  if (!bytes.length || bytes.length > maxEvidenceBytes || bytes.toString('base64') !== value.data) return null
  const signatures = {
    'image/jpeg': bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff,
    'image/png': bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])),
    'image/webp': bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP',
  }
  return signatures[value.mime] ? { mime: value.mime, data: value.data } : null
}

function evidenceParts(ref) {
  return [0, 1, 2].map(index => ref.collection('enrollmentReviewEvidence').doc(String(index)))
}
function removeEvidence(transaction, ref) {
  for (const part of evidenceParts(ref)) transaction.delete(part)
}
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
      const now = clock()
      await store.auditReview?.(uid, 'school-list', null, now)
      const expired = await queue.where('expiresAt', '<=', now).limit(10).get()
      for (const doc of expired.docs) {
        await db.runTransaction(async tx => {
          const current = (await tx.get(doc.ref)).data()
          if (current?.status === 'pending' && current.expiresAt <= now) {
            removeEvidence(tx, doc.ref)
            tx.delete(doc.ref)
          }
        })
      }
      const rows = await queue.where('expiresAt', '>', now).limit(20).get()
      return { requests: rows.docs.map(doc => ({ uid: doc.id, requestId: doc.data().requestId })) }
    }
    if (!input) {
      const now = clock()
      const reviewRef = queue.doc(uid)
      const review = await db.runTransaction(async tx => {
        const current = (await tx.get(reviewRef)).data()
        if (current?.status === 'pending' && current.expiresAt <= now) {
          removeEvidence(tx, reviewRef)
          tx.delete(reviewRef)
          return null
        }
        return current
      })
      if (review?.expiresAt > now) return { status: 'pending' }
      const evidence = (await ref('verifiedEligibility', uid).get()).data()
      if (eligibility(evidence, now) === 'review') return { status: 'verified' }
      const identity = (await ref('identityVerificationRequests', uid).get()).data()
      if (identity?.status !== 'approved') return { status: 'identity_required' }
      if (review?.retryAfter > now) return { status: 'cooldown' }
      return { status: review?.status === 'unconfirmed' ? 'unconfirmed' : 'available' }
    }
    if (!staff) {
      if (input.action !== 'request' || Object.keys(input).sort().join(',') !== 'action,screenshot') return null
      const screenshot = parseScreenshot(input.screenshot)
      if (!screenshot) return null
      return db.runTransaction(async tx => {
        const now = clock()
        await ensureChangesAllowed(tx, db, uid, now)
        const requestRef = queue.doc(uid)
        const row = (await tx.get(requestRef)).data()
        const identity = (await tx.get(ref('identityVerificationRequests', uid))).data()
        const profile = (await tx.get(ref('profiles', uid))).data()
        const evidence = (await tx.get(ref('verifiedEligibility', uid))).data()
        if (row?.expiresAt > now || row?.retryAfter > now ||
            eligibility(evidence, now) === 'review' || identity?.status !== 'approved' ||
            !profile?.firstName || !profile.lastName || !profile.birthDate) return null
        if (row?.status === 'pending' && row.expiresAt <= now) removeEvidence(tx, requestRef)
        const requestId = randomUUID()
        const width = Math.ceil(screenshot.data.length / 3)
        for (const [index, part] of evidenceParts(requestRef).entries()) {
          tx.set(part, { requestId, mime: screenshot.mime, segment: screenshot.data.slice(index * width, (index + 1) * width), expiresAt: new Date(now + 7 * day) })
        }
        tx.set(requestRef, { status: 'pending', requestId, binding: binding(profile, email), mime: screenshot.mime, evidenceStored: true, expiresAt: now + 7 * day })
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
    await store.auditReview?.(uid, 'school-attempt-' + input.action, subject, clock())
    const account = await auth.getUser(subject)
    if (account.disabled || !account.emailVerified || !student(account.email)) return null
    return db.runTransaction(async tx => {
      await ensureWritable(tx, db, subject)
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
        const parts = await tx.getAll(...evidenceParts(queue.doc(subject)))
        const segments = parts.map(snapshot => snapshot.data())
        if (segments.length !== 3 || segments.some(part => part?.requestId !== requestId || typeof part.segment !== 'string')) return null
        const ticket = randomUUID()
        tx.update(queue.doc(subject), { ticket, openedBy: uid, openedAt: now })
        return {
          ticket, firstName: profile.firstName, lastName: profile.lastName,
          email: account.email, birthDate: profile.birthDate, screenshotMime: row.mime,
          screenshot: segments.map(part => part.segment).join(''),
          years: Object.keys(policy.graduationDates).filter(year => policy.graduationDates[year] > now),
        }
      }
      if (!row.ticket || row.ticket !== input.ticket || row.openedBy !== uid ||
          now - row.openedAt >= 5 * 60_000) return null
      const evidence = input.action === 'approve' ? manualEvidence(input, profile, now, policy) : null
      if (!evidence && input.action !== 'decline') return null
      const status = evidence ? 'verified' : 'unconfirmed'
      removeEvidence(tx, queue.doc(subject))
      tx.set(queue.doc(subject), {
        status, reviewedBy: uid, reviewedAt: now, method: 'manual-skyward-screenshot', evidenceDeleted: true,
        ...(evidence ? {} : { retryAfter: now + day }),
      })
      if (evidence) tx.set(evidenceRef, evidence)
      else if (previous) tx.update(evidenceRef, { recheckAt: now })
      return { status }
    })
  }
}
