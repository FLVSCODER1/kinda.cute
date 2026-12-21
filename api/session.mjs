import { getFirebaseAccountService } from '../server/firebase-admin.mjs'
import { consumeSigninRateLimit } from '../server/account-rate-limit.mjs'

const headers = {
  'Cache-Control': 'no-store',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'X-Content-Type-Options': 'nosniff',
}

function reply(res, status, body) {
  for (const [key, value] of Object.entries(headers)) res.setHeader(key, value)
  return res.status(status).json(body)
}

function validRequestOrigin(req) {
  if (req.headers['sec-fetch-site'] === 'cross-site') return false
  const origin = req.headers.origin
  if (!origin) return true
  try {
    return new URL(origin).host === req.headers.host
  } catch {
    return false
  }
}

export function createSessionHandler({
  getRateLimitStore = () => getFirebaseAccountService().store,
  getRateLimitSecret = () => process.env.FIREBASE_PRIVATE_KEY,
  fetchRequest = (...args) => fetch(...args),
  now = () => Date.now(),
} = {}) {
  return async function handler(req, res) {
    res.setHeader('Allow', 'POST')
    if (req.method !== 'POST') return reply(res, 405, { error: 'Method not allowed.' })
    if (!validRequestOrigin(req)) return reply(res, 403, { error: 'Request origin not allowed.' })

    const contentType = req.headers['content-type']?.split(';')[0].trim()
    if (contentType !== 'application/json') {
      return reply(res, 415, { error: 'Send sign-in data as JSON.' })
    }
    const size = Number(req.headers['content-length'])
    if (Number.isFinite(size) && size > 4096) {
      return reply(res, 413, { error: 'Sign-in data is too large.' })
    }
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      return reply(res, 400, { error: 'Sign-in data is required.' })
    }
    if (Buffer.byteLength(JSON.stringify(req.body), 'utf8') > 4096) {
      return reply(res, 413, { error: 'Sign-in data is too large.' })
    }
    if (Object.keys(req.body).some(key => key !== 'email' && key !== 'password')) {
      return reply(res, 400, { error: 'Sign-in data contains unsupported fields.' })
    }

    const email = typeof req.body.email === 'string'
      ? req.body.email.trim().toLowerCase()
      : ''
    const password = typeof req.body.password === 'string' ? req.body.password : ''
    if (!/^[^@\s]+@student\.allenisd\.org$/u.test(email)) {
      return reply(res, 400, { error: 'Use a student.allenisd.org email address.' })
    }
    if (password.length < 8 || password.length > 128) {
      return reply(res, 400, { error: 'Check your email and password.' })
    }

    const apiKey = process.env.FIREBASE_WEB_API_KEY
    if (!apiKey) return reply(res, 503, { error: 'Sign-in is temporarily unavailable.' })

    try {
      const allowed = await consumeSigninRateLimit(
        getRateLimitStore(),
        email,
        getRateLimitSecret(),
        now(),
      )
      if (!allowed) return reply(res, 429, { error: 'Too many sign-in attempts. Try again later.' })
    } catch (error) {
      console.error('Sign-in rate-limit check failed.', error)
      return reply(res, 503, { error: 'Sign-in is temporarily unavailable.' })
    }

    try {
      const response = await fetchRequest(
        `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password, returnSecureToken: true }),
        },
      )
      const body = await response.json()
      if (!response.ok) {
        const code = body.error?.message
        if (code === 'TOO_MANY_ATTEMPTS_TRY_LATER') {
          return reply(res, 429, { error: 'Too many sign-in attempts. Try again later.' })
        }
        if (code === 'USER_DISABLED') {
          return reply(res, 403, { error: 'This account cannot sign in. Contact support.' })
        }
        return reply(res, 401, { error: 'Email or password is incorrect.' })
      }

      if (typeof body.idToken !== 'string' || body.idToken.length < 20) {
        console.error('Firebase sign-in response did not contain an ID token.')
        return reply(res, 503, { error: 'Sign-in is temporarily unavailable.' })
      }

      const lookup = await fetchRequest(
        `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idToken: body.idToken }),
        },
      )
      if (!lookup.ok) {
        console.error('Firebase account verification lookup failed.')
        return reply(res, 503, { error: 'Sign-in is temporarily unavailable.' })
      }
      const account = (await lookup.json()).users?.[0]
      const verifiedEmail = typeof account?.email === 'string'
        ? account.email.trim().toLowerCase()
        : ''
      if (!/^[^@\s]+@student\.allenisd\.org$/u.test(verifiedEmail) || verifiedEmail !== email) {
        return reply(res, 403, { error: 'A verified student.allenisd.org account is required.' })
      }
      if (account.emailVerified !== true) {
        return reply(res, 403, { error: 'Verify your email using the link we sent before signing in.' })
      }

      return reply(res, 200, { email: verifiedEmail, idToken: body.idToken })
    } catch (error) {
      console.error('Firebase sign-in request failed.', error)
      return reply(res, 503, { error: 'Sign-in is temporarily unavailable.' })
    }
  }
}

export default createSessionHandler()
