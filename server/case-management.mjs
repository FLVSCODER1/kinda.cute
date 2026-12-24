import { randomUUID } from 'node:crypto'

const day = 86400000
const lease = 30 * 60000
const replies = new Map([
  ['reviewed', 'Staff finished reviewing this request.'],
  ['unchanged', 'Staff reviewed your appeal and the original decision stands.'],
  ['recheck', 'Staff requested another review. Check Verification for updates.'],
  ['followup', 'Staff need more information. Please contact your school office through an official channel.'],
  ['safety', 'Staff reviewed the concern. If you are still at risk, please contact a trusted adult now.'],
])
const decisionSource = new Map([
  ['Photo decision', 'identityVerificationRequests'],
  ['Enrollment decision', 'enrollmentReviews'],
])

export function validDecision(input) {
  if (!input || typeof input.id !== 'string' || !/^[\w-]{1,145}$/.test(input.id) ||
      typeof input.version !== 'string' || !/^[\w-]{1,128}$/.test(input.version)) return false
  const fields = Object.keys(input).sort().join()
  if (fields === 'action,id,reply,version') return input.action === 'reviewed' && replies.has(input.reply)
  return fields === 'action,id,version' && ['claim','release','escalated','reviewed','suspend','reinstate'].includes(input.action)
}

export function assignment(row, uid, now) {
  if (!row.assignee || !(row.leaseUntil > now)) return 'available'
  return row.assignee === uid ? 'mine' : 'busy'
}

export function timeline(row, now) {
  const events = Array.isArray(row?.events) ? row.events : []
  return events.filter(event => event.at > now - 30 * day && event.at <= now)
    .map(({ action, at }) => ({ action, at })).slice(-20)
}

export function appendEvent(row, action, at) {
  return [...timeline(row, at).slice(-19), { action, at }]
}

export async function updateCase({ db, ref, input, uid, now, audit, record }) {
  return db.runTransaction(async tx => {
    const row = (await tx.get(ref)).data()
    const { action } = input
    if (!row || row.version !== input.version || !['open','escalated'].includes(row.state) ||
        row.state === action || row.owner === uid || ref.id !== row.owner + '-' + row.kind) return false
    const assigned = assignment(row, uid, now)
    if (assigned === 'busy' || (action === 'release' && assigned !== 'mine') ||
        (action === 'claim' && assigned !== 'available')) return false

    // An appeal must not be resolved or reserved by the original decision maker.
    if (row.kind === 'appeal' && row.topic === 'Account restriction' &&
        (await tx.get(db.collection('staffHolds').doc(row.owner))).data()?.actor === uid) return false
    const source = row.kind === 'appeal' && decisionSource.get(row.topic)
    if (source && ['claim', 'reviewed'].includes(action)) {
      const decision = (await tx.get(db.collection(source).doc(row.owner))).data()
      if (decision?.reviewedBy === uid) return false
    }
    if (['unchanged','recheck'].includes(input.reply) && row.kind !== 'appeal') return false
    if (input.reply === 'safety' && row.kind !== 'safety') return false
    const patch = { updated: now, version: randomUUID(), events: appendEvent(row, action, now) }
    if (['suspend','reinstate'].includes(action)) {
      if ((await tx.get(db.collection('accountClosures').doc(row.owner))).data()) return false
      if (assigned !== 'mine' || !/^[\w-]{1,128}$/.test(row.owner)) return false
      const hold = db.collection('staffHolds').doc(row.owner)
      const prior = (await tx.get(hold)).data()
      const requested = row.kind === 'support' && row.topic === 'Suspend changes for account recovery'
      const appeal = row.kind === 'appeal' && row.topic === 'Account restriction'
      if (action === 'suspend') {
        if (!requested || prior?.until > now || row.holdUsed || row.suspendedUntil ||
            !Number.isSafeInteger(row.created) || now - row.created >= day || row.created > now) return false
        patch.holdUsed = true
        patch.suspendedUntil = now + day
        tx.set(hold, { until: now + day, actor: uid, expiresAt: new Date(now + day) })
      } else {
        if ((!requested && !appeal) || !(prior?.until > now) || prior.actor === uid) return false
        if (appeal) {
          const support = db.collection('privacyCases').doc(row.owner + '-support')
          const related = (await tx.get(support)).data()
          if (related?.owner === row.owner && related.suspendedUntil === prior.until) {
            tx.update(support, { suspendedUntil: null, version: randomUUID(),
              events: appendEvent(related, action, now),
              ...(related.topic === 'Suspend changes for account recovery' && related.state !== 'reviewed'
                ? { reply: 'Staff lifted the restriction.', updated: now } : {}) })
          }
        }
        tx.delete(hold)
        patch.suspendedUntil = null
      }
      patch.assignee = null
      patch.leaseUntil = 0
      patch.reply = action === 'suspend' ? 'Staff paused profile and verification changes for 24 hours.' : 'Staff lifted the restriction.'
    } else if (action === 'claim') {
      patch.assignee = uid
      patch.leaseUntil = now + lease
    } else {
      patch.assignee = null
      patch.leaseUntil = 0
    }
    if (action === 'reviewed') {
      patch.state = action
      patch.reply = replies.get(input.reply || 'reviewed')
      patch.expiresAt = new Date(now + 30 * day)
    } else if (action === 'escalated') {
      patch.state = action
      patch.reply = 'Staff flagged your request for further review.'
    }
    tx.update(ref, patch)
    tx.set(audit.doc(), record(action, input.id))
    return true
  })
}
