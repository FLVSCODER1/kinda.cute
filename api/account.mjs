import { emergencyPaused } from '../server/emergency.mjs'
import { getFirebaseAccountService } from '../server/firebase-admin.mjs'
import { consumeSignupRateLimit } from '../server/account-rate-limit.mjs'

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

export function createAccountHandler({
  getRateLimitStore = () => getFirebaseAccountService().store,
  getRateLimitSecret = () => process.env.FIREBASE_PRIVATE_KEY,
  fetchRequest = (...args) => fetch(...args),
  now = () => Date.now(),
} = {}) {
  return async function handler(req, res) {
    if (emergencyPaused(res)) return
    res.setHeader('Allow', 'POST')
    if (req.method !== 'POST') return reply(res, 405, { error: 'Method not allowed.' })
    if (!validRequestOrigin(req)) return reply(res, 403, { error: 'Request origin not allowed.' })

    const contentType = req.headers['content-type']?.split(';')[0].trim()
    if (contentType !== 'application/json') {
      return reply(res, 415, { error: 'Send account data as JSON.' })
    }
    const size = Number(req.headers['content-length'])
    if (Number.isFinite(size) && size > 4096) {
      return reply(res, 413, { error: 'Account data is too large.' })
    }
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      return reply(res, 400, { error: 'Account data is required.' })
    }
    if (Buffer.byteLength(JSON.stringify(req.body), 'utf8') > 4096) {
      return reply(res, 413, { error: 'Account data is too large.' })
    }

    const email = typeof req.body?.email === 'string'
      ? req.body.email.trim().toLowerCase()
      : ''
    const password = typeof req.body?.password === 'string' ? req.body.password : ''
    if (!/^[^@\s]+@student\.allenisd\.org$/u.test(email)) {
      return reply(res, 400, { error: 'Use a student.allenisd.org email address.' })
    }
    if (password.length < 8 || password.length > 128) {
      return reply(res, 400, { error: 'Password must be 8–128 characters.' })
    }

    const apiKey = process.env.FIREBASE_WEB_API_KEY
    if (!apiKey) return reply(res, 503, { error: 'Account creation is temporarily unavailable.' })

    let allowed
    try {
      const store = getRateLimitStore()
      // Bound requests spread across distinct email addresses in the pilot.
      allowed = await store.consumeRateLimit('signup-global', now(), 120, 60_000) &&
        await consumeSignupRateLimit(store, email, getRateLimitSecret(), now())
    } catch {
      console.error('Signup rate-limit check failed.')
      return reply(res, 503, { error: 'Account creation is temporarily unavailable.' })
    }
    if (!allowed) return reply(res, 429, { error: 'Too many signup attempts. Try again later.' })

    try {
      const signUp = await fetchRequest(
        `https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password, returnSecureToken: true }),
        },
      )
      const signUpBody = await signUp.json()
      if (!signUp.ok) {
        const code = signUpBody.error?.message
        if (code === 'EMAIL_EXISTS') return reply(res, 409, { error: 'An account already exists for this email.' })
        if (code?.startsWith('INVALID_PASSWORD')) return reply(res, 400, { error: 'Use a valid password.' })
        return reply(res, 400, { error: 'Could not create the account.' })
      }

      let verificationSent = false
      try {
        const verification = await fetchRequest(
          `https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key=${encodeURIComponent(apiKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ requestType: 'VERIFY_EMAIL', idToken: signUpBody.idToken }),
          },
        )
        verificationSent = verification.ok
      } catch {
        verificationSent = false
      }

      if (!verificationSent) {
        let accountRemoved = false
        try {
          const deletion = await fetchRequest(
            `https://identitytoolkit.googleapis.com/v1/accounts:delete?key=${encodeURIComponent(apiKey)}`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ idToken: signUpBody.idToken }),
            },
          )
          accountRemoved = deletion.ok
        } catch {
          accountRemoved = false
        }

        if (!accountRemoved) {
          console.error('Firebase account cleanup failed after verification email delivery failed.')
          return reply(res, 503, {
            error: 'The account may exist, but verification email delivery failed. Contact support before retrying.',
          })
        }
        return reply(res, 502, { error: 'Verification email could not be sent. No account was created; try again.' })
      }

      return reply(res, 201, { verificationEmailSent: true })
    } catch {
      return reply(res, 503, { error: 'Account creation is temporarily unavailable.' })
    }
  }
}

export default createAccountHandler()
