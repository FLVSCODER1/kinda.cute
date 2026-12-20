import { AccountError, createAccountService } from '../server/account-service.mjs'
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

export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'PUT') {
    res.setHeader('Allow', 'GET, PUT')
    return reply(res, 405, { error: 'Method not allowed.' })
  }
  if (!validRequestOrigin(req)) return reply(res, 403, { error: 'Request origin not allowed.' })
  if (process.env.KINDA_BACKEND_ENABLED !== 'true') {
    return reply(res, 503, { error: 'Account services are not open.' })
  }

  const authorization = req.headers.authorization
  const token = typeof authorization === 'string' && authorization.startsWith('Bearer ')
    ? authorization.slice(7).trim()
    : ''
  if (!token) return reply(res, 401, { error: 'Sign in with an eligible account.' })

  if (req.method === 'PUT') {
    const contentType = req.headers['content-type']?.split(';')[0].trim()
    if (contentType !== 'application/json') {
      return reply(res, 415, { error: 'Send profile data as JSON.' })
    }
    const size = Number(req.headers['content-length'])
    if (Number.isFinite(size) && size > 8192) return reply(res, 413, { error: 'Profile is too large.' })
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      return reply(res, 400, { error: 'Profile data is required.' })
    }
    if (Buffer.byteLength(JSON.stringify(req.body), 'utf8') > 8192) {
      return reply(res, 413, { error: 'Profile is too large.' })
    }
  }

  try {
    const { auth, store } = getFirebaseAccountService()
    const service = createAccountService({ auth, store })
    if (req.method === 'GET') {
      const profile = await service.getProfile(token)
      return reply(res, 200, { profile })
    }
    const profile = await service.saveDraft(token, req.body)
    return reply(res, 200, { profile })
  } catch (error) {
    if (error instanceof AccountError) return reply(res, error.status, { error: error.message })
    console.error('Account profile request failed.')
    return reply(res, 503, { error: 'Account service is temporarily unavailable.' })
  }
}
