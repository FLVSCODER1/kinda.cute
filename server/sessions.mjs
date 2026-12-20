import { createHash, randomBytes } from 'node:crypto'
import { enrollmentStatus } from '../src/enrollment.mjs'

const lifetime = 15 * 60 * 1000
const digest = token => createHash('sha256').update(token).digest('hex')
const validText = value => typeof value === 'string' && value.trim().length > 0
const validToken = token => typeof token === 'string' && /^[A-Za-z0-9_-]{43}$/.test(token)

// The trusted provider consumes a one-use proof, then supplies current enrollment
// by opaque subject. Never pass browser assertions directly into this boundary.
async function readIdentity(provider, subject) {
  if (!validText(subject)) return null
  const identity = await provider.lookup(subject)
  if (identity?.subject !== subject || !validText(identity.revision)) return null
  return identity
}

function active(session, now) {
  return Number.isSafeInteger(now) && Number.isSafeInteger(session.issuedAt) &&
    Number.isSafeInteger(session.expiresAt) && now >= session.issuedAt && now < session.expiresAt &&
    session.expiresAt - session.issuedAt <= lifetime &&
    validText(session.subject) && validText(session.revision)
}

// A positive permit must exist independently of the session. Never create
// records for unknown tokens during logout, including during an outage.
async function removeConfirmed(storage, key, run) {
  try {
    return await run(() => storage.remove(key)) === true
  } catch {
    return false
  }
}

// Storage is mandatory. A private fallback would miss logout on another worker.
export function createSessionService(provider, clock = Date.now, store, { timeoutMs = 5000 } = {}) {
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 60_000) {
    throw new RangeError('Invalid session operation timeout')
  }

  // Bound each dependency call, including cleanup. A timeout is never an
  // acknowledgement. Adapters must also cancel their own network I/O.
  async function run(operation) {
    let timer
    try {
      return await Promise.race([
        Promise.resolve().then(operation),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('Session operation timed out')), timeoutMs)
        })
      ])
    } finally {
      clearTimeout(timer)
    }
  }

  for (const storage of [store, store?.permits]) {
    if (!['insert', 'get', 'remove'].every(method => typeof storage?.[method] === 'function')) {
      throw new TypeError('Session and permit store required')
    }
  }
  if (store.permits === store) throw new TypeError('Separate permit store required')
  if (typeof store.generation !== 'function') throw new TypeError('Issuance generation required')
  if (typeof store.permits.epoch !== 'function') throw new TypeError('Permit epoch required')

  async function invalidate(key) {
    // Try both even on synchronous errors. Either confirmed deletion breaks
    // the pair. A second attempt is safe if a write lost its acknowledgement.
    const results = await Promise.all([
      removeConfirmed(store, key, run), removeConfirmed(store.permits, key, run)
    ])
    return results.some(Boolean)
  }

  async function readSession(key) {
    const [session, expiry] = await run(() => Promise.all([store.get(key), store.permits.get(key)]))
    if (session == null && expiry == null) return null
    // If one half vanished or changed, revoke both before recovery can
    // restore the pair. Unknown tokens never cause new writes.
    if (!session || !Number.isSafeInteger(expiry) || session.expiresAt !== expiry) {
      throw new Error('Inconsistent session records')
    }
    return session
  }

  async function issue(proof) {
    if (!validText(proof)) return null
    try {
      // A pause must invalidate even proofs already in flight when it began.
      const [generation, issuance] = await run(() => Promise.all([store.permits.epoch(), store.generation()]))
      if (!Number.isSafeInteger(issuance) || issuance < 1) return null
      if (!Number.isSafeInteger(generation) || generation < 1) return null
      const claimed = await run(() => provider.consume(proof))
      const identity = await run(() => readIdentity(provider, claimed))
      const now = clock()
      if (enrollmentStatus(identity?.record, now) !== 'review') return null
      const { subject, revision, record } = identity
      const expiresAt = Math.min(now + lifetime, record.recheckAt, record.graduationAt)
      const token = randomBytes(32).toString('base64url')
      const session = { subject, revision, issuedAt: now, expiresAt }
      const key = digest(token)
      if (!active(session, now)) return null
      try {
        // Commit the subject-bearing record last, conditional on no erasure
        // since proof consumption began. A late permit alone grants nothing.
        if (await run(() => store.permits.insert(key, expiresAt, now, generation)) !== true ||
            !active(session, clock()) ||
            await run(() => store.insert(key, session, issuance)) !== true ||
            !await readSession(key) || !active(session, clock())) {
          await invalidate(key)
          return null
        }
      } catch {
        await invalidate(key)
        return null
      }
      return { token, expiresAt }
    } catch {
      return null
    }
  }

  async function authorize(token, action, owner) {
    if (!validToken(token) || !validText(owner)) return false
    if (action !== 'draft:read' && action !== 'draft:write') return false
    const key = digest(token)
    try {
      const session = await readSession(key)
      if (!session || session.subject !== owner) return false
      if (active(session, clock())) {
        const identity = await run(() => readIdentity(provider, owner))
        // Read again after provider I/O. Separate connections return distinct objects.
        const current = await readSession(key)
        const now = clock()
        if (current && active(current, now) && current.subject === owner &&
            current.revision === session.revision && current.issuedAt === session.issuedAt &&
            current.expiresAt === session.expiresAt && identity?.revision === current.revision &&
            enrollmentStatus(identity.record, now) === 'review') return true
      }
    } catch {
      // A failed evidence or storage read must never grant access.
    }
    await invalidate(key)
    return false
  }

  async function revoke(token) {
    if (!validToken(token)) return false
    return invalidate(digest(token))
  }

  return { issue, authorize, revoke }
}
