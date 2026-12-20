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

  try {
    const signUp = await fetch(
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

    await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requestType: 'VERIFY_EMAIL', idToken: signUpBody.idToken }),
      },
    )

    return reply(res, 201, {
      idToken: signUpBody.idToken,
      expiresIn: signUpBody.expiresIn,
    })
  } catch {
    return reply(res, 503, { error: 'Account creation is temporarily unavailable.' })
  }
}
