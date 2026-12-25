// Keep Firebase credentials and permission checks on the account backend.
export function reportsGateway(environment, request = fetch) {
  return async (req, res) => {
    res.setHeader('Cache-Control', 'private, no-store')
    const fail = code => res.status(code).json({ status: 'unavailable' })
    if (environment !== 'production') return fail(404)
    const { method, headers, body } = req
    if (!['GET', 'POST'].includes(method)) return fail(405)
    if (headers['sec-fetch-site'] !== 'same-origin' ||
        (headers.origin && headers.origin !== 'https://' + headers.host)) return fail(403)
    if (!/^Bearer \S+$/.test(headers.authorization || '')) return fail(401)
    const target = new URL('https://kindawantu.vercel.app/api/moderation')
    const upstream = { Authorization: headers.authorization }
    if (method === 'GET') {
      const status = new URL(req.url, 'https://local.invalid').searchParams.get('status') || 'open'
      if (!['open', 'dismissed', 'action_taken'].includes(status)) return fail(400)
      target.searchParams.set('status', status)
    } else {
      if (!headers.origin || headers['content-type']?.split(';')[0] !== 'application/json' ||
          !body || Object.keys(body).sort().join() !== 'notes,reportId,resolution' ||
          Buffer.byteLength(JSON.stringify(body)) > 8192) return fail(400)
      upstream['Content-Type'] = 'application/json'
    }
    try {
      const response = await request(target.href, {
        method, headers: upstream, redirect: 'error', signal: AbortSignal.timeout(15000),
        body: method === 'POST' ? JSON.stringify(body) : undefined,
      })
      if (!response.ok) return fail(response.status)
      const data = await response.json()
      if (method === 'GET' && !Array.isArray(data.reports)) return fail(502)
      return res.status(200).json(data)
    } catch {
      return fail(502)
    }
  }
}

export default reportsGateway(process.env.VERCEL_GIT_COMMIT_REF === 'main' ? process.env.VERCEL_ENV : 'preview')
