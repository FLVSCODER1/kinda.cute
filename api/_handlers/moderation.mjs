import { emergencyPaused } from '../../server/emergency.mjs'
import { getFirebaseAccountService } from '../../server/firebase-admin.mjs'
import { registerSession } from '../../server/session-ledger.mjs'
import { currentFirebaseIdentity, FirebaseIdentityError, isVerificationReviewer } from '../../server/firebase-identity.mjs'

const RESOLUTIONS = new Set(['dismissed', 'action_taken'])
const REPORT_STATUSES = new Set(['open', 'dismissed', 'action_taken'])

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

export function createModerationHandler({
  getService = getFirebaseAccountService,
  now = () => Date.now(),
} = {}) {
  return async function handler(req, res) {
    if (emergencyPaused(res)) return
    if (!['GET', 'POST'].includes(req.method)) {
      res.setHeader('Allow', 'GET, POST')
      return reply(res, 405, { error: 'Method not allowed.' })
    }
    if (!validRequestOrigin(req)) return reply(res, 403, { error: 'Request origin not allowed.' })

    const authorization = req.headers.authorization
    const token = typeof authorization === 'string' && authorization.startsWith('Bearer ')
      ? authorization.slice(7).trim()
      : ''
    if (!token) return reply(res, 401, { error: 'Sign in with a reviewer account.' })

    if (req.method === 'POST') {
      const contentType = req.headers['content-type']?.split(';')[0].trim()
      if (contentType !== 'application/json') {
        return reply(res, 415, { error: 'Send moderation data as JSON.' })
      }
      if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
        return reply(res, 400, { error: 'Moderation data is required.' })
      }
    }

    try {
    const { auth, store } = getService()
    const actor = await currentFirebaseIdentity(auth, token)
    if (!isVerificationReviewer(actor) || actor.email.endsWith('@student.allenisd.org')) {
      return reply(res, 403, { error: 'Staff reviewer access is required.' })
    }
    const { claims } = actor

      const timestamp = now()
      if (await registerSession(auth, claims, token, timestamp) === false) {
        return reply(res, 401, { error: 'Sign in again to continue.' })
      }

      const allowed = await store.consumeRateLimit(
        `moderation-${claims.uid}`,
        timestamp,
        60,
        60_000,
      )
      if (!allowed) return reply(res, 429, { error: 'Too many requests. Try again shortly.' })

      if (req.method === 'GET') {
        const url = new URL(req.url || '', 'https://local.invalid')
        const status = url.searchParams.get('status')?.trim() || 'open'
        if (!REPORT_STATUSES.has(status)) {
          return reply(res, 400, { error: 'Invalid report status.' })
        }
        const reports = await store.listReports(status)
        return reply(res, 200, { reports })
      }

      const { reportId, resolution, notes } = req.body
      if (typeof reportId !== 'string' || !reportId.trim()) {
        return reply(res, 400, { error: 'A reportId is required.' })
      }
      if (typeof resolution !== 'string' || !RESOLUTIONS.has(resolution)) {
        return reply(res, 400, { error: 'Resolution must be "dismissed" or "action_taken".' })
      }
      const cleanNotes = typeof notes === 'string' ? notes.trim() : ''
      if (cleanNotes.length > 500 || /[<>]/u.test(cleanNotes)) {
        return reply(res, 400, { error: 'Notes must be 500 characters or fewer.' })
      }

      const result = await store.resolveReport(
        reportId.trim(),
        claims.uid,
        resolution,
        cleanNotes,
        timestamp,
      )
      if (result.status === 'not_found') return reply(res, 404, { error: 'Report not found.' })
      if (result.status === 'already_resolved') {
        return reply(res, 409, { error: 'Report has already been resolved.' })
      }

      await store.auditReview(claims.uid, `report_${resolution}`, reportId.trim(), timestamp)
      return reply(res, 200, result)
    } catch (error) {
      if (error instanceof FirebaseIdentityError) return reply(res, error.status, { error: error.message })
      console.error('Moderation request failed.')
      return reply(res, 503, { error: 'Moderation service is temporarily unavailable.' })
    }
  }
}

export default createModerationHandler()