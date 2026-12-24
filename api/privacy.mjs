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
const replyLabels = {
  reviewed: 'Staff finished reviewing this request.',
  unchanged: 'Staff reviewed your appeal and the original decision stands.',
  recheck: 'Staff requested another review. Check Verification for updates.',
  followup: 'Staff need more information. Please contact your school office through an official channel.',
  safety: 'Staff reviewed the concern. If you are still at risk, please contact a trusted adult now.',
}
const labels = ['escalated', 'reviewed']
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
        if (!input || (fields === 'action,after' && input.action === 'page')) {
          let query = cases.where('state', 'in', ['open','escalated'])
          if (input) {
            if (typeof input.after !== 'string' || !/^[\w-]{1,145}$/.test(input.after)) return fail(400)
            const cursor = await cases.doc(input.after).get()
            if (!cursor.exists) return fail(409)
            query = query.startAfter(cursor)
          }
          const rows = await query.limit(101).get()
          const requests = rows.docs.slice(0, 100).map(doc => {
            const { owner, version, ...row } = doc.data()
            return { uid: owner, ...publicCase(row), version, id: doc.id }
          }).sort((a,b) => Number(b.kind === 'safety') - Number(a.kind === 'safety') || a.created - b.created)
          await audit.add(record('privacy-list', null))
          return send({ requests, next: rows.docs.length > 100 ? rows.docs[99].id : null })
        }
        const withReply = fields === 'action,id,reply,version' && input.action === 'reviewed' &&
          typeof input.reply === 'string' && Object.hasOwn(replyLabels, input.reply)
        if ((!withReply && fields !== 'action,id,version') || typeof input.id !== 'string' || !/^[A-Za-z0-9_-]{1,145}$/.test(input.id) || !safeId(input.version) ||
            !labels.includes(input.action)) return fail(400)
        const ref = cases.doc(input.id)
        const ok = await db.runTransaction(async tx => {
          const row = (await tx.get(ref)).data()
          if (!row || row.version !== input.version || !['open','escalated'].includes(row.state) ||
              row.state === input.action || row.owner === uid) return false
          if (input.reply === 'unchanged' && row.kind !== 'appeal') return false
          if (input.reply === 'safety' && row.kind !== 'safety') return false
          if (input.reply === 'recheck' && row.kind !== 'appeal') return false
          const reply = input.action === 'escalated'
            ? 'Staff flagged your request for further review.' : replyLabels[input.reply || 'reviewed']
          tx.update(ref, { reply, state: input.action, version: randomUUID(), updated: now,
            ...(input.action === 'reviewed' ? { expiresAt: new Date(now + 30 * day) } : {}) })
          tx.set(audit.doc(), record(input.action, input.id))
          return true
        })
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
        const [settings, ...rows] = await db.getAll(db.collection('notificationSettings').doc(uid), ...kinds.map(own))
        const preferences = notificationPreferences(settings.data())
        return send({ preferences, requests: rows.flatMap(doc => {
          const row = doc.data()
          return row?.owner === uid && (!row.expiresAt || row.updated + 30 * day > now)
            ? [publicCase(row)] : []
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
              ...(input.kind === 'safety' ? { state: 'escalated' } : {}) })
            return input.kind === 'safety' ? 'escalated' : row.state
          }
          return row.state
        }
        const state = input.topic === 'Threat or immediate danger' ? 'escalated' : 'open'
        tx.set(ref, { owner: uid, kind: input.kind, state, created: now, version: randomUUID(),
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
