// Restrict cleanup to known record types. Never remove unresolved cases,
// incomplete closures, eligibility decisions, or records without an expiry.
const policy = [
  ['identityVerificationRequests', 'pending', 'identityVerificationRequests'],
  ['enrollmentReviews', 'pending', 'enrollmentReviewEvidence'],
  ['identityVerificationChallenges'],
  ['reviewAudit'],
  ['backendRateLimits'],
  ['changePauses'],
  ['staffHolds'],
  ['appSessions'],
  ['privacyCases', 'reviewed'],
  ['accountClosures', 'closed'],
]

export function expired(row, now, required) {
  const expiry = row?.expiresAt
  const ms = expiry instanceof Date ? expiry.getTime() : expiry?.toMillis?.() ?? expiry
  return Number.isSafeInteger(ms) && ms > 0 && ms <= now &&
    (!required || (row.state ?? row.status) === required)
}

export async function sweep(db, { now = Date.now(), apply = false } = {}) {
  const counts = {}
  for (const [name, required, parts] of policy) {
    const cutoff = name === 'enrollmentReviews' ? now : new Date(now)
    const query = db.collection(name).where('expiresAt', '<=', cutoff)
      .select('expiresAt', 'state', 'status').limit(50)
    const batch = await query.get()
    let count = 0
    for (const doc of batch.docs) {
      if (!expired(doc.data(), now, required)) continue
      if (!apply) { count++; continue }
      const removed = await db.runTransaction(async tx => {
        const current = (await tx.get(doc.ref)).data()
        if (!expired(current, now, required)) return false
        if (parts) {
          for (const part of ['0','1','2']) tx.delete(doc.ref.collection(parts).doc(part))
        }
        tx.delete(doc.ref)
        return true
      })
      if (removed) count++
    }
    counts[name] = { count, fullBatch: batch.docs.length === 50 }
  }
  return counts
}
