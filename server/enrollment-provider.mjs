// Only inject trusted server adapters. All three use the same internal subject
// after verified account linking. Email is never a join key.
export function createEnrollmentProvider({ accounts, ages, roster }) {
  return {
    consume: proof => accounts.consume(proof),

    async lookup(subject) {
      if (typeof subject !== 'string' || !subject.trim()) return null
      const [account, age, enrollment] = await Promise.all([
        accounts.lookup(subject), ages.lookup(subject), roster.lookup(subject)
      ])
      const evidence = [account, age, enrollment]
      for (const item of evidence) {
        if (item?.subject !== subject || typeof item.revision !== 'string' || !item.revision.trim()) return null
        if (!Number.isSafeInteger(item.verifiedAt) || !Number.isSafeInteger(item.validUntil) ||
            item.verifiedAt >= item.validUntil) return null
      }
      if (enrollment.role !== 'student' || !Number.isSafeInteger(enrollment.semesterEndsAt)) return null
      const quarterlyRecheckAt = Math.max(...evidence.map(item => item.verifiedAt)) + 90 * 24 * 60 * 60 * 1000

      // The session policy checks the intersection against its trusted clock
      // after all lookups finish. Changes to any source invalidate old sessions.
      return {
        subject,
        revision: JSON.stringify(evidence.map(item => item.revision)),
        record: {
          verifiedAt: Math.max(...evidence.map(item => item.verifiedAt)),
          recheckAt: Math.min(
            quarterlyRecheckAt,
            enrollment.semesterEndsAt,
            ...evidence.map(item => item.validUntil),
          ),
          graduationAt: enrollment.graduationAt,
          suspended: account.suspended,
          reviewRequired: account.reviewRequired,
          emailVerified: account.emailVerified,
          emailDomain: account.emailDomain,
          ageYears: age.ageYears,
          ageVerified: age.ageVerified,
          campus: enrollment.primaryCampus,
          currentStudent: enrollment.currentStudent
        }
      }
    }
  }
}
