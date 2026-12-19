import { createHash, randomBytes } from 'node:crypto'
import { enrollmentStatus } from '../src/enrollment.mjs'

const lifetime = 15 * 60 * 1000
const digest = token => createHash('sha256').update(token).digest('hex')
const validText = value => typeof value === 'string' && value.trim().length > 0

// The trusted provider consumes a one-use proof, then supplies current enrollment
// by opaque subject. Never pass browser assertions directly into this boundary.
async function readIdentity(provider, subject) {
  if (!validText(subject)) return null
  const identity = await provider.lookup(subject)
  if (identity?.subject !== subject || !validText(identity.revision)) return null
  return identity
}

// Process-local only. No production provider, HTTP route or shared store yet.
export function createSessionService(provider, clock = Date.now) {
  const sessions = new Map()

  async function issue(proof) {
    if (!validText(proof)) return null
    let identity
    try {
      identity = await readIdentity(provider, await provider.consume(proof))
    } catch {
      return null
    }
    const now = clock()
    if (enrollmentStatus(identity?.record, now) !== 'review') return null
    for (const [key, session] of sessions) {
      if (session.expiresAt <= now) sessions.delete(key)
    }
    const { subject, revision, record } = identity
    const expiresAt = Math.min(now + lifetime, record.recheckAt, record.graduationAt)
    const token = randomBytes(32).toString('base64url')
    sessions.set(digest(token), { subject, revision, issuedAt: now, expiresAt })
    return { token, expiresAt }
  }

  async function authorize(token, action, owner) {
    if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) return false
    const key = digest(token)
    const session = sessions.get(key)
    if (!session || session.subject !== owner) return false
    if (action !== 'draft:read' && action !== 'draft:write') return false

    let identity
    try {
      identity = await readIdentity(provider, session.subject)
    } catch {
      // A failed lookup invalidates this session, just like a lost enrollment.
      identity = null
    }
    // Recheck after the await so logout and expiry win over in-flight lookups.
    const now = clock()
    if (sessions.get(key) !== session || now < session.issuedAt || now >= session.expiresAt ||
        !identity || identity.revision !== session.revision || enrollmentStatus(identity.record, now) !== 'review') {
      sessions.delete(key)
      return false
    }
    return true
  }

  function revoke(token) {
    if (typeof token === 'string') sessions.delete(digest(token))
  }

  return { issue, authorize, revoke }
}
