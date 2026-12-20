const DAY = 24 * 60 * 60 * 1000

function utcDate(value) {
  if (!Number.isSafeInteger(value)) return null
  const date = new Date(value)
  return Number.isFinite(date.valueOf()) ? date : null
}

export function ageAt(birthDate, now) {
  const birth = utcDate(birthDate)
  if (!birth) return null
  const date = utcDate(now)
  if (!date || birth.valueOf() > date.valueOf()) return null

  let age = date.getUTCFullYear() - birth.getUTCFullYear()
  const month = date.getUTCMonth() - birth.getUTCMonth()
  if (month < 0 || (month === 0 && date.getUTCDate() < birth.getUTCDate())) age -= 1
  return age
}

export function birthdayAfter(birthDate, now) {
  const birth = utcDate(birthDate)
  const date = utcDate(now)
  if (!birth || !date) return false
  return birth.getUTCMonth() === date.getUTCMonth() && birth.getUTCDate() === date.getUTCDate()
}

export function eligibility(record, now) {
  if (!record || !Number.isSafeInteger(now)) return 'unverified'
  if (record.suspended !== false) return 'hold'
  if (!record.birthDate || record.ageVerified !== true) return 'unverified'

  const age = ageAt(record.birthDate, now)
  if (!Number.isInteger(age)) return 'unverified'
  if (age < 14) return 'age'
  if (age >= 19) return 'age'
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

export function peerEligible(left, right, now) {
  if (!left || !right) return false
  const leftAge = ageAt(left.birthDate, now)
  const rightAge = ageAt(right.birthDate, now)
  if (!Number.isInteger(leftAge) || !Number.isInteger(rightAge)) return false

  // Adult/minor contact remains closed until the policy is separately reviewed.
  if ((leftAge >= 18) !== (rightAge >= 18)) return false

  const thresholdDays = leftAge >= 18 || rightAge >= 18 ? 425 : 790
  const birthGap = Math.abs(left.birthDate - right.birthDate)
  return birthGap <= thresholdDays * DAY
}
