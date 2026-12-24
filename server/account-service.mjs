import { registerSession } from './session-ledger.mjs'
import { prompts as cardPrompts } from '../public/customize.mjs'
import { hasContact } from '../public/safety.mjs'
import { clean, key } from '../public/interests.mjs'
import { ageAt } from '../src/eligibility.mjs'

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
  const allowed = new Set(['displayName', 'lastName', 'bio', 'interests', 'photo', 'discoverable', 'prompts', 'card'])
  if (Object.keys(value).some(key => !allowed.has(key))) {
    return { valid: false, error: 'Profile contains unsupported fields.' }
  }

  const { displayName, lastName, interests, photo } = value
  const discoverable = value.discoverable ?? false
  const prompts = value.prompts === undefined ? [] : value.prompts
  if (!Array.isArray(prompts) || prompts.length > 6 || prompts.some(answer =>
    typeof answer !== 'string' || answer.length > 120 || /[<>]/u.test(answer) || hasContact(answer))) {
    return { valid: false, error: 'Use up to six short answers without links or contact details.' }
  }
  const bio = value.bio ?? ''
  if (typeof discoverable !== 'boolean') {
    return { valid: false, error: 'Choose whether your profile may be considered for discovery.' }
  }
  if (typeof displayName !== 'string' || displayName.trim().length < 1 ||
      displayName.trim().length > 32 || /[<>]/u.test(displayName)) {
    return { valid: false, error: 'Name must be 1–32 characters.' }
  }
  if (typeof lastName !== 'string' || lastName.trim().length > 64 ||
      !/^[\p{L}][\p{L}\p{M} .’'\-]*$/u.test(lastName.trim()) || hasContact(lastName)) {
    return { valid: false, error: 'Enter your last name as shown on school records (up to 64 characters).' }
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
  if (value.card !== undefined) {
    const card = value.card
    const options = [[0, 1, 2, 3, 4], ['Dots', 'Gradient', 'Stripes', 'Plain'],
      ['Thin', 'Double', 'Bold', 'None'], ['Rounded', 'Serif', 'Mono'], ['Classic', 'Story', 'Compact']]
    if (!card || typeof card !== 'object' || Array.isArray(card) ||
        Object.keys(card).some(k => !['style', 'answers', 'questions', 'gallery'].includes(k)) ||
        !Array.isArray(card.style) || card.style.length !== 5 || !options.every((list, i) => list.includes(card.style[i])) ||
        !Array.isArray(card.answers) || !card.answers.length || card.answers.length > 5 ||
        !Array.isArray(card.questions) || card.questions.length !== card.answers.length ||
        new Set(card.questions).size !== card.questions.length || card.questions.some(q => !cardPrompts.includes(q)) ||
        card.answers.some(a => typeof a !== 'string' || a.length > 150 || /[<>]/u.test(a) || hasContact(a))) {
      return { valid: false, error: 'Check your card settings and answers. Remove links or contact details.' }
    }
    if (!Array.isArray(card.gallery) || card.gallery.length > 5 || !card.gallery.every(validProfilePhoto) ||
        new Set([photo, ...card.gallery]).size !== card.gallery.length + 1 ||
        card.gallery.reduce((size, item) => size + item.length, photo.length) > MAX_PROFILE_PHOTO_LENGTH) {
      return { valid: false, error: 'Use distinct photos. Replace a large cover or remove a photo to fit.' }
    }
  }
  const uniqueInterests = [...new Map(interests.map(item => [key(item), item.trim()])).values()]
  return {
    valid: true,
    value: {
      displayName: displayName.trim(),
      firstName: displayName.trim(),
      lastName: lastName.trim(),
      bio: bio.trim(),
      prompts: prompts.map(answer => answer.trim()),
      ...(value.card ? { card: value.card } : {}),
      interests: uniqueInterests,
      photo,
      discoverable,
    },
  }
}

function parseBirthDate(value, now) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/u.test(value)) return null
  const [year, month, day] = value.split('-').map(Number)
  const timestamp = Date.UTC(year, month - 1, day)
  const date = new Date(timestamp)
  const today = new Date(now)
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 ||
      date.getUTCDate() !== day || timestamp > Date.UTC(
        today.getUTCFullYear(),
        today.getUTCMonth(),
        today.getUTCDate(),
      )) return null
  return timestamp
}

function publicProfile(profile, now) {
  const { birthDate, ...fields } = profile
  const age = Number.isSafeInteger(birthDate) ? ageAt(birthDate, now) : null
  return { ...fields, age }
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
    if (await registerSession(auth, claims, idToken, now) === false) {
      throw new AccountError(401, 'Sign in again to continue.')
    }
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
      return publicProfile(profile, now)
    },

    async createProfile(idToken, input) {
      const { uid, now } = await principal(idToken)
      if (!input || typeof input !== 'object' || Array.isArray(input)) {
        throw new AccountError(400, 'Profile data is required.')
      }
      const birthDate = parseBirthDate(input.birthDate, now)
      if (!birthDate) throw new AccountError(400, 'Enter a valid date of birth.')
      const { birthDate: ignored, ...profileInput } = input
      const result = validateProfile(profileInput)
      if (!result.valid) throw new AccountError(400, result.error)
      const { displayName, bio, interests } = result.value
      if (hasContact(displayName) || hasContact(bio) || interests.some(hasContact)) {
        throw new AccountError(400, 'Remove contact details and links from your profile.')
      }
      const saved = await store.createProfile(uid, result.value, birthDate, now)
      if (!saved) throw new AccountError(409, 'Initial setup is already complete. Edit your profile instead.')
      return publicProfile(saved, now)
    },

    async saveProfile(idToken, input) {
      const { uid, now } = await principal(idToken)
      const existing = await store.getProfile(uid, now)
      if (!existing?.birthDate) {
        throw new AccountError(409, 'Complete initial setup before editing your profile.')
      }
      const result = validateProfile(existing.card && input && typeof input === 'object' &&
        !Array.isArray(input) && input.card === undefined ? { ...input, card: existing.card } : input)
      if (!result.valid) throw new AccountError(400, result.error)
      if (input.prompts === undefined && Array.isArray(existing.prompts)) result.value.prompts = existing.prompts
      const { displayName, bio, interests } = result.value
      if (hasContact(displayName) || hasContact(bio) || interests.some(hasContact)) {
        throw new AccountError(400, 'Remove contact details and links from your profile.')
      }
      const saved = await store.saveProfile(uid, result.value, now)
      if (saved?.nameLocked) throw new AccountError(409, 'Names cannot change during or after an approved review.')
      if (!saved) throw new AccountError(503, 'Profile storage is temporarily unavailable.')
      return publicProfile(saved, now)
    },
  }
}
