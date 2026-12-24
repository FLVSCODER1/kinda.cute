import { randomInt, randomUUID } from 'node:crypto'
import { currentFirebaseIdentity, FirebaseIdentityError, isVerificationReviewer } from './firebase-identity.mjs'

const STUDENT_EMAIL = /^[^@\s]+@student\.allenisd\.org$/u
const PHOTO_PREFIX = 'data:image/jpeg;base64,'
const MAX_PHOTO_BYTES = 2 * 1024 * 1024
const CHALLENGE_LIFETIME = 10 * 60 * 1000
const CHALLENGE_LIMIT = 6
const REQUEST_LIFETIME = 7 * 24 * 60 * 60 * 1000

export class VerificationError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

function photoBytes(value) {
  if (typeof value !== 'string' || !value.startsWith(PHOTO_PREFIX)) return null
  const encoded = value.slice(PHOTO_PREFIX.length)
  if (!/^[A-Za-z0-9+/]+={0,2}$/u.test(encoded)) return null
  const bytes = Buffer.from(encoded, 'base64')
  if (bytes.length > MAX_PHOTO_BYTES || bytes.toString('base64') !== encoded ||
      bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8 ||
      bytes.at(-2) !== 0xff || bytes.at(-1) !== 0xd9) return null
  return bytes
}

async function identity(auth, idToken, role) {
  let result
  try {
    result = await currentFirebaseIdentity(auth, idToken)
  } catch (error) {
    if (error instanceof FirebaseIdentityError) {
      throw new VerificationError(error.status, error.message)
    }
    throw error
  }
  if (role === 'student' && !STUDENT_EMAIL.test(result.email)) {
    throw new VerificationError(403, 'A verified student.allenisd.org account is required.')
  }
  if (role === 'reviewer' && !isVerificationReviewer(result)) {
    throw new VerificationError(403, 'An authorized verification reviewer account is required.')
  }
  return result
}

export function createVerificationService({
  auth,
  store,
  clock = Date.now,
  makeId = randomUUID,
  makeCode = () => String(randomInt(100000, 1000000)),
} = {}) {
  async function reviewer(idToken) {
    const identityResult = await identity(auth, idToken, 'reviewer')
    const now = clock()
    const allowed = await store.consumeRateLimit(
      `verification-review-${identityResult.uid}`,
      now,
      60,
      60_000,
    )
    if (!allowed) throw new VerificationError(429, 'Too many review requests. Try again shortly.')
    return { ...identityResult, now }
  }

  return {
    async createChallenge(idToken) {
      const { uid } = await identity(auth, idToken, 'student')
      const now = clock()
      const profile = await store.getProfileName(uid)
      if (!profile || typeof profile.displayName !== 'string' || !profile.displayName.trim() ||
          !profile.lastName?.trim()) {
        throw new VerificationError(409, 'Complete your private profile setup before requesting review.')
      }
      const allowed = await store.consumeRateLimit(
        `verification-challenge-${uid}`,
        now,
        CHALLENGE_LIMIT,
        24 * 60 * 60 * 1000,
      )
      if (!allowed) {
        throw new VerificationError(429,
          `You've reached the limit of ${CHALLENGE_LIMIT} code requests. Try again 24 hours after your first request.`)
      }

      const challenge = {
        challengeId: makeId(),
        code: makeCode(),
        createdAt: now,
        expiresAt: now + CHALLENGE_LIFETIME,
      }
      if (!(await store.createVerificationChallenge(uid, challenge, now))) {
        throw new VerificationError(409, 'A verification request is already pending or approved.')
      }
      return { challengeId: challenge.challengeId, code: challenge.code, expiresAt: challenge.expiresAt }
    },

    async submit(idToken, input) {
      const { uid, email } = await identity(auth, idToken, 'student')
      if (!input || typeof input !== 'object' || Array.isArray(input) ||
          Object.keys(input).some(key => !['challengeId', 'photo'].includes(key)) ||
          typeof input.challengeId !== 'string' ||
          !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(input.challengeId) ||
          !photoBytes(input.photo)) {
        throw new VerificationError(400, 'Submit a valid new JPEG capture and its challenge.')
      }
      const now = clock()
      const result = await store.createVerificationRequest(uid, {
        challengeId: input.challengeId,
        email,
        photo: input.photo,
        expiresAt: now + REQUEST_LIFETIME,
      }, now)
      if (!result) {
        throw new VerificationError(409, 'That challenge expired or was already used. Request a new one.')
      }
      return { status: 'pending', submittedAt: now }
    },

    async status(idToken) {
      const { uid } = await identity(auth, idToken, 'student')
      const status = await store.getVerificationStatus(uid, clock())
      if (!status) return null
      const result = { status: status.status, submittedAt: status.submittedAt }
      if (Number.isSafeInteger(status.reviewedAt)) result.reviewedAt = status.reviewedAt
      return result
    },

    async pending(idToken) {
      const { uid, now } = await reviewer(idToken)
      await store.auditReview?.(uid, 'photo-list', null, now)
      return store.listPendingVerificationRequests(now)
    },

    async pendingPhoto(idToken, subjectUid) {
      const { uid, now } = await reviewer(idToken)
      if (typeof subjectUid !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/u.test(subjectUid)) {
        throw new VerificationError(400, 'Invalid verification request.')
      }
      await store.auditReview?.(uid, 'photo-read', subjectUid, now)
      const photo = await store.getPendingVerificationPhoto(subjectUid, now)
      if (!photo) throw new VerificationError(404, 'That pending photo is unavailable.')
      const bytes = photoBytes(photo)
      if (!bytes) throw new VerificationError(503, 'The verification photo is invalid.')
      return bytes
    },

    async decide(idToken, input) {
      const { uid, now } = await reviewer(idToken)
      if (!input || typeof input !== 'object' || Array.isArray(input) ||
          Object.keys(input).some(key => !['uid', 'decision'].includes(key)) ||
          typeof input.uid !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/u.test(input.uid) ||
          !['approved', 'rejected'].includes(input.decision)) {
        throw new VerificationError(400, 'Choose an available request and a valid decision.')
      }
      if (input.uid === uid) throw new VerificationError(403, 'You cannot review your own account.')
      await store.auditReview?.(uid, 'photo-attempt-' + input.decision, input.uid, now)
      const decided = await store.decideVerificationRequest(input.uid, uid, input.decision, now)
      if (!decided) throw new VerificationError(409, 'That request is no longer pending.')
      return { status: input.decision, reviewedAt: decided.reviewedAt }
    },
  }
}

export const verificationLimits = Object.freeze({
  maxPhotoBytes: MAX_PHOTO_BYTES,
  challengeLifetimeMs: CHALLENGE_LIFETIME,
  requestLifetimeMs: REQUEST_LIFETIME,
})
