import { ChangesPaused } from '../server/privacy-controls.mjs'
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

export function createVerificationChallengeHandler({
  isProduction = () => process.env.VERCEL_ENV === 'production',
  getService = () => {
    const { auth, store } = getFirebaseAccountService()
    return createVerificationService({ auth, store })
  },
} = {}) {
  return async function handler(req, res) {
    if (emergencyPaused(res)) return
    res.setHeader('Allow', 'POST')
    if (!isProduction()) return reply(res, 404, { error: 'Identity review is unavailable.' })
    if (req.method !== 'POST') return reply(res, 405, { error: 'Method not allowed.' })
    if (!validRequestOrigin(req)) return reply(res, 403, { error: 'Request origin not allowed.' })
    if (typeof req.url === 'string' && new URL(req.url, 'https://local.invalid').search) {
      return reply(res, 400, { error: 'Query input is not allowed.' })
    }
    if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') {
      return reply(res, 415, { error: 'Send an empty JSON object.' })
    }
    const size = Number(req.headers['content-length'])
    if (Number.isFinite(size) && size > 4096) {
      return reply(res, 413, { error: 'Challenge request is too large.' })
    }
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body) ||
        Object.keys(req.body).length || Buffer.byteLength(JSON.stringify(req.body), 'utf8') > 4096) {
      return reply(res, 400, { error: 'Send an empty JSON object.' })
    }
    const authorization = req.headers.authorization
    const token = typeof authorization === 'string' && authorization.startsWith('Bearer ')
      ? authorization.slice(7).trim()
      : ''
    if (!token) return reply(res, 401, { error: 'Sign in with an eligible account.' })

    try {
      return reply(res, 201, await getService().createChallenge(token))
    } catch (error) {
      if (error instanceof ChangesPaused) return reply(res, 423, { error: error.message })
      if (error instanceof VerificationError) return reply(res, error.status, { error: error.message })
      console.error('Verification challenge request failed.')
      return reply(res, 503, { error: 'Verification is temporarily unavailable.' })
    }
  }
}

export default createVerificationChallengeHandler()
