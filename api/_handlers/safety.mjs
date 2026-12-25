import { ChangesPaused } from '../../server/privacy-controls.mjs'
import { emergencyPaused } from '../../server/emergency.mjs'
import { getFirebaseAccountService } from '../../server/firebase-admin.mjs'
import { registerSession } from '../../server/session-ledger.mjs'

const REPORT_REASONS = new Set([
  'harassment',
  'spam',
  'inappropriate_content',
  'impersonation',
  'safety_concern',
  'other',
])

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

export function createSafetyHandler({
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
      return reply(res, 415, { error: 'Send safety data as JSON.' })
    }
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      return reply(res, 400, { error: 'Safety action data is required.' })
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
        `safety-${claims.uid}`,
        timestamp,
        20,
        60_000,
      )
      if (!allowed) return reply(res, 429, { error: 'Too many requests. Try again shortly.' })

      const { action, targetUid, reason, details, matchId } = req.body
      if (typeof targetUid !== 'string' || !targetUid.trim() || targetUid.trim() === claims.uid) {
        return reply(res, 400, { error: 'A valid target user is required.' })
      }

      if (action === 'block') {
        const result = await store.blockUser(claims.uid, targetUid.trim(), timestamp)
        return reply(res, 200, result)
      }

      if (action === 'report') {
        if (typeof reason !== 'string' || !REPORT_REASONS.has(reason)) {
          return reply(res, 400, { error: 'Choose a valid report reason.' })
        }
        const cleanDetails = typeof details === 'string' ? details.trim() : ''
        if (cleanDetails.length > 500 || /[<>]/u.test(cleanDetails)) {
          return reply(res, 400, { error: 'Report details must be 500 characters or fewer.' })
        }
        const cleanMatchId = typeof matchId === 'string' && matchId.trim() ? matchId.trim() : null
        const result = await store.reportUser(
          claims.uid,
          targetUid.trim(),
          reason,
          cleanDetails,
          cleanMatchId,
          timestamp,
        )
        return reply(res, 201, result)
      }

      return reply(res, 400, { error: 'Action must be "block" or "report".' })
    } catch (error) {
      if (error instanceof ChangesPaused) return reply(res, 423, { error: error.message })
      console.error('Safety request failed.')
      return reply(res, 503, { error: 'Safety service is temporarily unavailable.' })
    }
  }
}

export default createSafetyHandler()