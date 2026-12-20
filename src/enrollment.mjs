// Pure policy for trusted verification results. Never trust flags supplied by a client.
// Passing this step only permits a profile to advance to review.
export function enrollmentStatus(record, now) {
  if (!record || !Number.isSafeInteger(now)) return 'unverified'
  if (record.suspended !== false) return 'hold'
  if (record.ageVerified !== true || !Number.isInteger(record.ageYears)) return 'unverified'
  if (record.ageYears < 14 || record.ageYears >= 19) return 'age'
  if (record.campus !== 'allen-high') return 'campus'
  if (record.emailVerified !== true || record.emailDomain !== 'student.allenisd.org') return 'unverified'
  if (record.currentStudent !== true) return 'unverified'
  if (record.reviewRequired !== false) return 'hold'
  const { verifiedAt, recheckAt, graduationAt } = record
  if (![verifiedAt, recheckAt, graduationAt].every(Number.isSafeInteger) ||
      verifiedAt > now || verifiedAt >= recheckAt || verifiedAt >= graduationAt) return 'unverified'
  if (now >= graduationAt) return 'graduated'
  if (now >= recheckAt) return 'expired'
  return 'review'
}
