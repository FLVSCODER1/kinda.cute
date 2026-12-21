import { hasContact } from '../public/safety.mjs'
import { clean, key } from '../public/interests.mjs'

const MAX_PROFILE_PHOTO_LENGTH = 700 * 1024

function validProfilePhoto(value) {
  if (typeof value !== 'string' || value.length > MAX_PROFILE_PHOTO_LENGTH) return false
  const match = /^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/u.exec(value)
  if (!match) return false
  const bytes = Buffer.from(match[1], 'base64')
  return bytes.length > 0 &&
    bytes.toString('base64') === match[1] &&
    bytes[0] === 0xff && bytes[1] === 0xd8 &&
    bytes.at(-2) === 0xff && bytes.at(-1) === 0xd9
}

export function validateProfile(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { valid: false, error: 'Profile must be an object.' }
  }
  const allowed = new Set(['displayName', 'bio', 'interests', 'photo'])
  if (Object.keys(value).some(key => !allowed.has(key))) {
    return { valid: false, error: 'Profile contains unsupported fields.' }
  }

  const { displayName, interests, photo } = value
  const bio = value.bio ?? ''
  if (typeof displayName !== 'string' || displayName.trim().length < 1 ||
      displayName.trim().length > 32 || /[<>]/u.test(displayName)) {
    return { valid: false, error: 'Name must be 1–32 characters.' }
  }
  if (typeof bio !== 'string' || bio.length > 300 || /[<>]/u.test(bio)) {
    return { valid: false, error: 'Bio must be 300 characters or fewer.' }
  }
  if (!Array.isArray(interests) || interests.length > 12 ||
      interests.some(item => typeof item !== 'string' || item.trim().length < 1 ||
        item.trim().length > 36 || clean(item) !== item.trim())) {
    return { valid: false, error: 'Choose up to 12 valid interests.' }
  }
  if (!validProfilePhoto(photo)) {
    return { valid: false, error: 'Add one valid profile photo before saving.' }
  }
  const uniqueInterests = [...new Map(interests.map(item => [key(item), item.trim()])).values()]
  return {
    valid: true,
    value: {
      displayName: displayName.trim(),
      bio: bio.trim(),
      interests: uniqueInterests,
      photo,
    },
  }
}

const EMAIL_DOMAIN = 'student.allenisd.org'
const WINDOW_MS = 60_000
const REQUEST_LIMIT = 30

export class AccountError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

function emailAllowed(email, emailVerified) {
  if (emailVerified !== true || typeof email !== 'string') return false
  const parts = email.trim().toLowerCase().split('@')
  return parts.length === 2 && parts[1] === EMAIL_DOMAIN
}

export function createAccountService({ auth, store, clock = Date.now }) {
  async function principal(idToken) {
    if (typeof idToken !== 'string' || idToken.length < 20 || idToken.length > 8192) {
      throw new AccountError(401, 'Sign in with an eligible account.')
    }

    let claims
    try {
      claims = await auth.verifyIdToken(idToken, true)
    } catch {
      throw new AccountError(401, 'Sign in with an eligible account.')
    }
    if (typeof claims.uid !== 'string' || !claims.uid) {
      throw new AccountError(401, 'Sign in with an eligible account.')
    }

    let user
    try {
      user = await auth.getUser(claims.uid)
    } catch (error) {
      if (error?.code === 'auth/user-not-found' || error?.code === 'auth/invalid-user-token') {
        throw new AccountError(401, 'Sign in with an eligible account.')
      }
      throw new AccountError(503, 'Account verification is temporarily unavailable.')
    }
    if (user.disabled || !emailAllowed(user.email, user.emailVerified) ||
        !emailAllowed(claims.email, claims.email_verified) ||
        user.email.trim().toLowerCase() !== claims.email.trim().toLowerCase()) {
      throw new AccountError(403, 'A current verified student.allenisd.org account is required.')
    }

    const now = clock()
    if (!(await store.consumeRateLimit(claims.uid, now, REQUEST_LIMIT, WINDOW_MS))) {
      throw new AccountError(429, 'Too many requests. Try again shortly.')
    }
    return { uid: claims.uid, now }
  }

  return {
    async getProfile(idToken) {
      const { uid, now } = await principal(idToken)
      const profile = await store.getProfile(uid, now)
      if (!profile) return null
      return {
        displayName: profile.displayName,
        bio: profile.bio,
        interests: profile.interests,
        photo: profile.photo,
        status: profile.status,
        updatedAt: profile.updatedAt,
      }
    },

    async saveProfile(idToken, input) {
      const { uid, now } = await principal(idToken)
      const result = validateProfile(input)
      if (!result.valid) throw new AccountError(400, result.error)
      const { displayName, bio, interests } = result.value
      if (hasContact(displayName) || hasContact(bio) || interests.some(hasContact)) {
        throw new AccountError(400, 'Remove contact details and links from your profile.')
      }
      const saved = await store.saveProfile(uid, result.value, now)
      if (!saved) throw new AccountError(503, 'Profile storage is temporarily unavailable.')
      return {
        displayName: saved.displayName,
        bio: saved.bio,
        interests: saved.interests,
        photo: saved.photo,
        status: saved.status,
        updatedAt: saved.updatedAt,
      }
    },
  }
}
