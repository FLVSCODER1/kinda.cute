// Share the existing authorization, rate limits and Firebase store. Never copy service keys.
const routes = new Map([
  ['privacy', 'privacy'], ['login', 'session'], ['photo', 'verification-review'], ['school', 'enrollment'],
])
export function gateway(environment, request = fetch) {
  return async (req, res) => {
    res.setHeader('Cache-Control', 'private, no-store')
    const fail = status => res.status(status).json({ status: 'unavailable' })
    if (environment !== 'production') return fail(404)
    const { headers, body } = req
    if (req.method !== 'POST' || headers.origin !== 'https://' + headers.host ||
        headers['sec-fetch-site'] !== 'same-origin' ||
        headers['content-type']?.split(';')[0] !== 'application/json') return fail(403)
    const route = routes.get(body?.queue)
    const input = body?.input
    if (!route || (input !== null && (!input || typeof input !== 'object' || Array.isArray(input))) ||
        Buffer.byteLength(JSON.stringify(body)) > 3_000_000) return fail(400)
    const upstream = { 'Content-Type': 'application/json' }
    if (route === 'session') {
      if (!input || Object.keys(input).sort().join() !== 'email,password') return fail(400)
    } else {
      if (!/^Bearer \S+$/.test(headers.authorization ?? '')) return fail(401)
      if (route === 'enrollment' && input && !['inspect', 'approve', 'decline'].includes(input.action)) return fail(400)
      if (route === 'privacy' && input && !['authorize-export','suspend','reinstate','escalated','reviewed','claim','release','history','page','resolved','maintenance'].includes(input.action)) return fail(400)
      upstream.Authorization = headers.authorization
    }
    try {
      const response = await request('https://kindawantu.vercel.app/api/' + route, {
        method: input ? 'POST' : 'GET', headers: upstream, redirect: 'error',
        signal: AbortSignal.timeout(15000), body: input ? JSON.stringify(input) : undefined,
      })
      if (!response.ok) return fail(response.status)
      if (body.queue === 'photo' && input?.action === 'photo') {
        if (response.headers.get('content-type')?.split(';')[0] !== 'image/jpeg') return fail(502)
        res.setHeader('Content-Type', 'image/jpeg')
        return res.status(200).send(Buffer.from(await response.arrayBuffer()))
      }
      const data = await response.json()
      if (route === 'session') {
        if (data.role !== 'reviewer' || !data.idToken) return fail(403)
        return res.status(200).json({ idToken: data.idToken })
      }
      if (!input && !Array.isArray(data.requests)) return fail(403)
      return res.status(200).json(data)
    } catch {
      return fail(502)
    }
  }
}
export default gateway(process.env.VERCEL_GIT_COMMIT_REF === 'main' ? process.env.VERCEL_ENV : 'preview')
