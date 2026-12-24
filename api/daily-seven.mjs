import { registerSession } from '../server/session-ledger.mjs'
import { emergencyPaused } from '../server/emergency.mjs'
import { getFirebaseAccountService } from '../server/firebase-admin.mjs'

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

export function createDailySevenHandler({
  getService = getFirebaseAccountService,
  now = () => Date.now(),
} = {}) {
  return async function handler(req, res) {
    if (emergencyPaused(res)) return
    res.setHeader('Allow', 'GET')
    if (req.method !== 'GET') return reply(res, 405, { error: 'Method not allowed.' })
    if (!validRequestOrigin(req)) return reply(res, 403, { error: 'Request origin not allowed.' })
    if (typeof req.url === 'string' && new URL(req.url, 'https://local.invalid').search) {
      return reply(res, 400, { error: 'Query input is not allowed.' })
    }

    const authorization = req.headers.authorization
    const token = typeof authorization === 'string' && authorization.startsWith('Bearer ')
      ? authorization.slice(7).trim()
      : ''
    if (!token) return reply(res, 401, { error: 'Sign in with an eligible account.' })

    try {
      const { auth, store } = getService()
      const claims = await auth.verifyIdToken(token, true)
      const user = await auth.getUser(claims.uid)
      const email = typeof user.email === 'string' ? user.email.trim().toLowerCase() : ''
      if (user.disabled || user.emailVerified !== true ||
          !/^[^@\s]+@student\.allenisd\.org$/u.test(email) ||
          claims.email?.trim().toLowerCase() !== email || claims.email_verified !== true) {
        return reply(res, 403, { error: 'A current verified student.allenisd.org account is required.' })
      }

      const timestamp = now()
      if (await registerSession(auth, claims, token, timestamp) === false) {
        return reply(res, 401, { error: 'Sign in again to continue.' })
      }
      const allowed = await store.consumeRateLimit(
        `daily-seven-${claims.uid}`,
        timestamp,
        30,
        60_000,
      )
      if (!allowed) return reply(res, 429, { error: 'Too many requests. Try again shortly.' })
      // Keep peer data off the wire until the documented pilot gates are met.
      return reply(res, 200, { availability: 'pilot_closed', profiles: [] })
    } catch (error) {
      console.error('Account availability check failed.')
      return reply(res, 503, { error: 'Daily Seven is temporarily unavailable.' })
    }
  }
}

export default createDailySevenHandler()
