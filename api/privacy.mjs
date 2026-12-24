import { assignment, appendEvent, timeline, updateCase, validDecision } from '../server/case-management.mjs'
import { emergencyPaused } from '../server/emergency.mjs'
import { notificationPreferences } from '../server/notifications.mjs'
import { randomUUID } from 'node:crypto'
import { currentFirebaseIdentity, FirebaseIdentityError, isVerificationReviewer } from '../server/firebase-identity.mjs'

import { caseKinds as kinds, publicCase, ensureWritable, recentlyAuthenticated,
  eraseOwnAccount, exportAccount } from '../server/privacy-controls.mjs'
const topics = {
  safety: ['Harassment', 'Impersonation', 'Threat or immediate danger', 'Unwanted contact', 'Other safety concern'],
  appeal: ['Photo decision', 'Enrollment decision', 'Account restriction'],
  privacy: ['Exposed information', 'Data correction', 'Stored evidence', 'Other privacy concern'],
  support: ['Account access', 'Technical issue', 'Other support'],
}
const safeId = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value)
const day = 86400000

export async function withdraw(db, uid) {
  const identity = db.collection('identityVerificationRequests').doc(uid)
  const school = db.collection('enrollmentReviews').doc(uid)
  return db.runTransaction(async tx => {
    const [photo, enrollment] = await tx.getAll(identity, school)
    tx.delete(db.collection('identityVerificationChallenges').doc(uid))
    let count = 0
    for (const [snapshot, ref, group] of [
      [photo, identity, 'identityVerificationRequests'],
      [enrollment, school, 'enrollmentReviewEvidence'],
    ]) {
      if (snapshot.data()?.status !== 'pending') continue
      for (const index of ['0','1','2']) tx.delete(ref.collection(group).doc(index))
      tx.delete(ref)
      count++
    }
    return count
  })
}

export function privacyHandler(getService = async () =>
  (await import('../server/firebase-admin.mjs')).getFirebaseAccountService()) {
  return async (req, res) => {
    if (emergencyPaused(res)) return
    res.setHeader('Cache-Control', 'private, no-store')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    const fail = code => res.status(code).json({ status: 'unavailable' })
    const send = data => res.status(200).json(data)
    const h = req.headers
    if (req.url?.includes('?') || h['sec-fetch-site'] === 'cross-site' ||
        (h.origin && h.origin !== 'https://' + h.host)) return fail(403)
    if (!['GET','POST'].includes(req.method)) return fail(405)
    const input = req.method === 'POST' ? req.body : null
    if (req.method === 'POST' && (h['content-type']?.split(';')[0] !== 'application/json' ||
        !input || typeof input !== 'object' || Array.isArray(input) ||
        JSON.stringify(input).length > 512)) return fail(400)
    const token = h.authorization?.match(/^Bearer (\S+)$/)?.[1]
    if (!token) return fail(401)
    try {
      const { auth, db, store } = await getService()
      const actor = await currentFirebaseIdentity(auth, token)
      const { uid, email, claims, user } = actor
      const student = /^[^@\s]+@student\.allenisd\.org$/.test(email)
      const reviewer = isVerificationReviewer(actor)
      const staff = !student && reviewer && claims.safetyReviewer === true &&
        user.customClaims?.safetyReviewer === true
      if (!safeId(uid) || (!staff && (!student || reviewer))) return fail(403)
      const now = Date.now()
      if (!await store.consumeRateLimit('privacy-' + uid, now, 30, 60000)) return fail(429)
      const cases = db.collection('privacyCases')
      const audit = db.collection('reviewAudit')
      const record = (action, id) => ({ actor: uid, action, id, at: now, expiresAt: new Date(now + 90 * day) })
      const fields = Object.keys(input || {}).sort().join(',')
      if (staff) {
        if (fields === 'action' && input.action === 'maintenance') {
          const report = (await db.collection('maintenance').doc('retention').get()).data()
          const pending = await db.collection('accountClosures').where('state', '==', 'erasing').limit(101).get()
          const stalled = pending.docs.filter(doc => {
            const started = doc.data().started
            return !Number.isSafeInteger(started) || now - started >= 900000
          }).length
          const closures = { stalled, capped: pending.docs.length === 101 }
          await audit.add(record('maintenance-read', null))
          if (!report) return send({ state: 'unknown', closures })
          const { state, mode, started, finished, records, fullBatch } = report
          const stale = state === 'running' ? now - started > 300000 : now - finished > 36 * 3600000
          return send({ state, mode, started, finished, records, fullBatch, stale, closures })
        }
        if (fields === 'action' && input.action === 'history') {
          const result = await audit.orderBy('at', 'desc').limit(100).get()
          const entries = result.docs.flatMap(doc => {
            const { actor, action, at } = doc.data()
            return Number.isSafeInteger(at) && at > now - 90 * day && at <= now &&
              action !== 'history-read' ? [{ actor, action, at }] : []
          })
          await audit.add(record('history-read', null))
          return send({ entries })
        }
        if (!input || (fields === 'action,after' && input.action === 'page') ||
            (['action','action,after'].includes(fields) && input.action === 'resolved')) {
          const closed = input?.action === 'resolved'
          let query = cases.where('state', 'in', closed ? ['reviewed'] : ['open','escalated'])
          if (input && fields === 'action,after') {
            if (typeof input.after !== 'string' || !/^[\w-]{1,145}$/.test(input.after)) return fail(400)
            const cursor = await cases.doc(input.after).get()
            if (!cursor.exists) return fail(409)
            query = query.startAfter(cursor)
          }
          const rows = await query.limit(101).get()
          const requests = rows.docs.slice(0, 100).flatMap(doc => {
            const { owner, version, ...row } = doc.data()
            if (closed && !(row.updated > now - 30 * day)) return []
            return [{ uid: owner, ...publicCase(row), version, id: doc.id,
              ...(row.dangerReported === true ? { dangerReported: true } : {}),
              assignment: assignment(row, uid, now), events: timeline(row, now) }]
          }).sort((a,b) => Number(b.kind === 'safety') - Number(a.kind === 'safety') || a.created - b.created)
          await audit.add(record(closed ? 'resolved-list' : 'privacy-list', null))
          return send({ requests, next: rows.docs.length > 100 ? rows.docs[99].id : null })
        }
        if (!validDecision(input)) return fail(400)
        const ref = cases.doc(input.id)
        const ok = await updateCase({ db, ref, input, uid, now, audit, record })
        return ok ? send({ status: input.action }) : fail(409)
      }
      if (fields === 'action' && ['export', 'signout-all', 'erase'].includes(input.action)) {
        if (!recentlyAuthenticated(claims, now)) return res.status(403).json({ status: 'reauthenticate' })
        if (input.action === 'export') return send({ account: await exportAccount({ db, store }, actor, now) })
        if (input.action === 'signout-all') {
          await auth.revokeRefreshTokens(uid)
          return send({ status: 'revoked' })
        }
        if (h['sec-fetch-site'] !== 'same-origin' || !h.origin ||
            h['x-confirm-erasure'] !== 'DELETE') return fail(403)
        const status = await eraseOwnAccount({ db, auth }, actor, now)
        return send({ status })
      }
      const pause = db.collection('changePauses').doc(uid)
      if (fields === 'action' && ['pause-changes','resume-changes'].includes(input.action)) {
        if (!recentlyAuthenticated(claims, now)) return res.status(403).json({ status: 'reauthenticate' })
        const until = await db.runTransaction(async tx => {
          await ensureWritable(tx, db, uid)
          const current = (await tx.get(pause)).data()
          if (input.action === 'resume-changes') {
            tx.delete(pause)
            return null
          }
          if (current?.until > now) return current.until
          tx.set(pause, { until: now + day, expiresAt: new Date(now + day) })
          return now + day
        })
        return send({ pausedUntil: until })
      }
      if (fields === 'preferences') {
        const prefs = input.preferences
        if (!prefs || Object.keys(prefs).sort().join() !== 'categories,globalPrivacy,muteAll,quietHours' ||
            Object.keys(prefs.categories || {}).sort().join() !== 'checkins,matches,messages' ||
            Object.keys(prefs.quietHours || {}).sort().join() !== 'end,start') return fail(400)
        const validated = notificationPreferences(prefs)
        if (!validated) return fail(400)
        await db.runTransaction(async tx => {
          await ensureWritable(tx, db, uid)
          tx.set(db.collection('notificationSettings').doc(uid), validated)
        })
        return send({ preferences: validated })
      }
      const own = kind => cases.doc(uid + '-' + kind)
      if (!input) {
        const [settings, hold, ...rows] = await db.getAll(db.collection('notificationSettings').doc(uid), pause, ...kinds.map(own))
        const preferences = notificationPreferences(settings.data())
        const until = hold.data()?.until
        return send({ preferences, pausedUntil: until > now ? until : null, requests: rows.flatMap(doc => {
          const row = doc.data()
          return row?.owner === uid && (!row.expiresAt || row.updated + 30 * day > now)
            ? [{ ...publicCase(row), events: timeline(row, now) }] : []
        }) })
      }
      if (fields === 'action' && input.action === 'withdraw') {
        return send({ withdrawn: await withdraw(db, uid) })
      }
      if (!kinds.includes(input.kind) || (fields !== 'kind' &&
          (fields !== 'kind,topic' || !topics[input.kind]?.includes(input.topic)))) return fail(400)
      const ref = own(input.kind)
      const state = await db.runTransaction(async tx => {
        await ensureWritable(tx, db, uid)
        const row = (await tx.get(ref)).data()
        if (row && row.state !== 'reviewed') {
          if (input.topic && row.topic !== input.topic) {
            tx.update(ref, { topic: input.topic, updated: now, version: randomUUID(),
              assignee: null, leaseUntil: 0, reply: null, events: appendEvent(row, 'updated', now),
              ...(input.kind === 'safety' ? { state: 'escalated',
                dangerReported: row.dangerReported === true || row.topic === 'Threat or immediate danger' } : {}) })
            return input.kind === 'safety' ? 'escalated' : row.state
          }
          return row.state
        }
        const state = input.topic === 'Threat or immediate danger' ? 'escalated' : 'open'
        tx.set(ref, { owner: uid, kind: input.kind, state, created: now, version: randomUUID(),
          events: appendEvent(row, state === 'escalated' ? 'escalated' : 'opened', now),
          ...(input.topic ? { topic: input.topic } : {}) })
        return state
      })
      return send({ status: state })
    } catch (error) {
      return fail(error instanceof FirebaseIdentityError ? error.status : 503)
    }
  }
}
export default privacyHandler()
