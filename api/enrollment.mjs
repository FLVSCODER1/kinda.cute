import { ChangesPaused } from '../server/privacy-controls.mjs'
import { emergencyPaused } from '../server/emergency.mjs'
import { FirebaseIdentityError } from '../server/firebase-identity.mjs'
import { enrollmentPolicyFromEnvironment, enrollmentWorkflow } from '../server/enrollment-review.mjs'

export function createEnrollmentHandler({ policy = enrollmentPolicyFromEnvironment(), getService = async () => (await import('../server/firebase-admin.mjs')).getFirebaseAccountService() } = {}) {
  return async (req, res) => {
    if (emergencyPaused(res)) return
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    const reply = (code, status) => res.status(code).json({ status })
    if (!policy) return reply(503, 'unavailable')
    if (!['POST', 'GET'].includes(req.method)) return reply(405, 'invalid')
    if (req.headers['sec-fetch-site'] === 'cross-site' ||
        (req.headers.origin && req.headers.origin !== 'https://' + req.headers.host)) return reply(403, 'denied')
    if (req.url?.includes('?')) return reply(400, 'invalid')
    const token = req.headers.authorization?.match(/^Bearer (\S+)$/u)?.[1]
    if (!token) return reply(401, 'denied')
    const input = req.method === 'POST' ? req.body : null
    if (req.method === 'POST' && (req.headers['content-type']?.split(';')[0] !== 'application/json' ||
        !input || typeof input !== 'object' || Array.isArray(input))) return reply(400, 'invalid')
    try {
      const service = await getService()
      const run = enrollmentWorkflow({ ...service, policy })
      const result = await run(token, input)
      if (!result) return reply(403, 'denied')
      return res.status(200).json(result)
    } catch (error) {
      if (error instanceof ChangesPaused) return reply(423, 'paused')
      if (error instanceof FirebaseIdentityError) return reply(error.status, 'denied')
      return reply(503, 'unavailable')
    }
  }
}

export const config = { api: { bodyParser: { sizeLimit: '3mb' } } }
export default createEnrollmentHandler()
