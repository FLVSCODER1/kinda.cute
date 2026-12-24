import { recoverClosures } from '../server/closure-recovery.mjs'
import { randomUUID, timingSafeEqual } from 'node:crypto'
import { sweep } from '../server/retention.mjs'

export const config = { maxDuration: 60 }

function authorized(header, secret) {
  if (typeof secret !== 'string' || secret.trim().length < 32 || typeof header !== 'string') return false
  const expected = Buffer.from('Bearer ' + secret)
  const actual = Buffer.from(header)
  return expected.length === actual.length && timingSafeEqual(expected, actual)
}

export function retentionHandler({
  env = process.env,
  now = Date.now,
  cleanup = sweep,
  authentication = async () => (await import('../server/firebase-admin.mjs')).getFirebaseAccountService().auth,
  database = async () => (await import('../server/firebase-admin.mjs')).getFirebaseAccountService().db,
} = {}) {
  return async (req, res) => {
    res.setHeader('Cache-Control', 'private, no-store')
    const reply = (code, status) => res.status(code).json({ status })
    if (env.VERCEL_ENV !== 'production' || env.VERCEL_GIT_COMMIT_REF !== 'main' ||
        !['dry-run','apply'].includes(env.RETENTION_MODE)) return reply(404, 'unavailable')
    if (req.method !== 'GET' || req.url?.includes('?') || req.headers.origin ||
        !authorized(req.headers.authorization, env.CRON_SECRET)) return reply(403, 'denied')
    const apply = env.RETENTION_MODE === 'apply'
    if (env.KINDA_EMERGENCY_PAUSE === '1' || !env.FIREBASE_PROJECT_ID ||
        (apply && env.CONFIRM_RETENTION_PROJECT !== env.FIREBASE_PROJECT_ID)) return reply(503, 'paused')

    const run = randomUUID()
    const started = now()
    let db, ref
    try {
      db = await database()
      ref = db.collection('maintenance').doc('retention')
      const locked = await db.runTransaction(async tx => {
        const current = (await tx.get(ref)).data()
        if (current?.state === 'running' && current.started > started - 300000) return false
        tx.set(ref, { state: 'running', run, started, mode: env.RETENTION_MODE })
        return true
      })
      if (!locked) return reply(409, 'busy')
    } catch {
      return reply(503, 'unavailable')
    }
    async function finish(fields) {
      await db.runTransaction(async tx => {
        if ((await tx.get(ref)).data()?.run !== run) throw new Error('Stale run')
        tx.update(ref, { ...fields, finished: now() })
      })
    }
    try {
      const recovery = apply && env.RETRY_CONFIRMED_CLOSURES === '1'
        ? await recoverClosures(db, await authentication(), started) : null
      if (recovery && (recovery.failed || recovery.blocked || recovery.capped)) {
        console.warn('Closure recovery needs attention', recovery)
      }
      const counts = await cleanup(db, { now: started, apply })
      const batches = Object.values(counts)
      await finish({
        state: 'complete', ...(recovery ? { recovery } : {}),
        records: batches.reduce((sum, value) => sum + value.count, 0),
        fullBatch: batches.some(value => value.fullBatch),
      })
      return reply(200, 'complete')
    } catch {
      await finish({ state: 'incomplete' }).catch(() => {})
      return reply(503, 'incomplete')
    }
  }
}

export default retentionHandler()
