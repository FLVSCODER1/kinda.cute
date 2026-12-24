import { emergencyPaused } from '../server/emergency.mjs'
import { getFirebaseAccountService } from '../server/firebase-admin.mjs'
import { createVerificationService, VerificationError } from '../server/verification-service.mjs'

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

export function createVerificationReviewHandler({
  isProduction = () => process.env.VERCEL_ENV === 'production',
  getService = () => {
    const { auth, store } = getFirebaseAccountService()
    return createVerificationService({ auth, store })
  },
} = {}) {
  return async function handler(req, res) {
    if (emergencyPaused(res)) return
    res.setHeader('Allow', 'GET, POST')
    if (!isProduction()) return reply(res, 404, { error: 'Identity review is unavailable.' })
    if (!['GET', 'POST'].includes(req.method)) {
      return reply(res, 405, { error: 'Method not allowed.' })
    }
    if (!validRequestOrigin(req)) return reply(res, 403, { error: 'Request origin not allowed.' })
    const authorization = req.headers.authorization
    const token = typeof authorization === 'string' && authorization.startsWith('Bearer ')
      ? authorization.slice(7).trim()
      : ''
    if (!token) return reply(res, 401, { error: 'Sign in as an authorized reviewer.' })

    try {
      const service = getService()
      if (req.method === 'GET') {
        const url = new URL(req.url ?? '/', 'https://local.invalid')
        if (url.search) {
          return reply(res, 400, { error: 'Invalid review request.' })
        }
        return reply(res, 200, { requests: await service.pending(token) })
      }

      if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') {
        return reply(res, 415, { error: 'Send the review decision as JSON.' })
      }
      if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body) ||
          Buffer.byteLength(JSON.stringify(req.body), 'utf8') > 4096) {
        return reply(res, 400, { error: 'Review decision is required.' })
      }
      if (req.body.action === 'photo' &&
          Object.keys(req.body).every(key => ['action', 'uid'].includes(key))) {
        const photo = await service.pendingPhoto(token, req.body.uid)
        for (const [key, value] of Object.entries(headers)) res.setHeader(key, value)
        res.setHeader('Content-Type', 'image/jpeg')
        res.setHeader('Content-Disposition', 'inline; filename="verification.jpg"')
        return res.status(200).send(photo)
      }
      return reply(res, 200, await service.decide(token, req.body))
    } catch (error) {
      if (error instanceof VerificationError) return reply(res, error.status, { error: error.message })
      console.error('Verification review request failed.')
      return reply(res, 503, { error: 'Verification review is temporarily unavailable.' })
    }
  }
}

export default createVerificationReviewHandler()
