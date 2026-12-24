import { createHash } from 'node:crypto'
import { ensureWritable } from './privacy-controls.mjs'

const databases = new WeakMap()
export function bindSessionStore(auth, db) {
  databases.set(auth, db)
}

export function active(rows, now) {
  return (rows || []).filter(row => row.until > now)
}

// Only the digest is kept. Never evict revocations while a token is valid.
export async function registerSession(auth, claims, token, now = Date.now()) {
  const db = databases.get(auth)
  if (!db) return
  const until = claims.exp * 1000
  if (!Number.isSafeInteger(until) || until <= now) return false
  const id = createHash('sha256').update(token).digest('hex')
  const ref = db.collection('appSessions').doc(claims.uid)
  const check = snapshot => active(snapshot.data()?.rows, now).find(row => row.id === id)
  const previous = check(await ref.get())
  if (previous) return previous.revoked ? false : id
  return db.runTransaction(async tx => {
    await ensureWritable(tx, db, claims.uid)
    const snapshot = await tx.get(ref)
    const existing = check(snapshot)
    if (existing) return existing.revoked ? false : id
    const rows = active(snapshot.data()?.rows, now)
    if (rows.length >= 128) return false
    rows.push({ id, started: now, until })
    tx.set(ref, { rows, expiresAt: new Date(Math.max(...rows.map(row => row.until))) })
    return id
  })
}

export async function revokeSession(db, uid, id, now) {
  const ref = db.collection('appSessions').doc(uid)
  return db.runTransaction(async tx => {
    const rows = active((await tx.get(ref)).data()?.rows, now)
    const row = rows.find(row => row.id === id)
    if (!row) return false
    row.revoked = true
    tx.update(ref, { rows })
    return true
  })
}
