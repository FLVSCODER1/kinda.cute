import { ChangesPaused } from '../../server/privacy-controls.mjs'
import { emergencyPaused } from '../../server/emergency.mjs'
import { getFirebaseAccountService } from '../../server/firebase-admin.mjs'
import { registerSession } from '../../server/session-ledger.mjs'

const ALLOWED_ACTIONS = new Set(['unmatch', 'mute', 'unmute', 'archive', 'unarchive'])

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

export function createConversationsHandler({
  getService = getFirebaseAccountService,
  now = () => Date.now(),
} = {}) {
  return async function handler(req, res) {
    if (emergencyPaused(res)) return
    res.setHeader('Allow', 'POST')
    if (req.method !== 'POST') return reply(res, 405, { error: 'Method not allowed.' })
    if (!validRequestOrigin(req)) return reply(res, 403, { error: 'Request origin not allowed.' })

    const authorization = req.headers.authorization
    const token = typeof authorization === 'string' && authorization.startsWith('Bearer ')
      ? authorization.slice(7).trim()
      : ''
    if (!token) return reply(res, 401, { error: 'Sign in with an eligible account.' })

    const contentType = req.headers['content-type']?.split(';')[0].trim()
    if (contentType !== 'application/json') {
      return reply(res, 415, { error: 'Send conversation data as JSON.' })
    }
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      return reply(res, 400, { error: 'Conversation action data is required.' })
    }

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
        `conversations-${claims.uid}`,
        timestamp,
        30,
        60_000,
      )
      if (!allowed) return reply(res, 429, { error: 'Too many requests. Try again shortly.' })

      const { matchId, action } = req.body
      if (typeof matchId !== 'string' || !matchId.trim()) {
        return reply(res, 400, { error: 'A matchId is required.' })
      }
      if (typeof action !== 'string' || !ALLOWED_ACTIONS.has(action)) {
        return reply(res, 400, { error: 'Invalid conversation action.' })
      }

      const result = await store.updateConversation(claims.uid, matchId.trim(), action, timestamp)
      if (result.status === 'not_found') return reply(res, 404, { error: 'Conversation not found.' })
      if (result.status === 'forbidden' || result.status === 'blocked') {
        return reply(res, 403, { error: 'Conversation is not available.' })
      }
      if (result.status === 'unavailable') {
        return reply(res, 409, { error: 'This conversation is no longer active.' })
      }

      return reply(res, 200, result)
    } catch (error) {
      if (error instanceof ChangesPaused) return reply(res, 423, { error: error.message })
      console.error('Conversation update failed.')
      return reply(res, 503, { error: 'Conversation service is temporarily unavailable.' })
    }
  }
}

export default createConversationsHandler()