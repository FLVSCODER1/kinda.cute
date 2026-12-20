const QUARTER = 90 * 24 * 60 * 60 * 1000

export function eligibleAccount(record, now) {
  if (!record || !Number.isSafeInteger(now)) return false
  if (record.status !== 'verified' || record.provider !== 'persona') return false
  if (!Number.isInteger(record.ageYears) || record.ageYears < 14 || record.ageYears >= 19) return false
  if (!Number.isSafeInteger(record.verifiedAt) || !Number.isSafeInteger(record.validUntil)) return false
  return record.verifiedAt <= now &&
    record.validUntil > now &&
    record.validUntil > record.verifiedAt &&
    record.validUntil - record.verifiedAt <= QUARTER
}

export function validateProfileDraft(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { valid: false, error: 'Profile must be an object.' }
  }
  const allowed = new Set(['displayName', 'bio', 'interests'])
  if (Object.keys(value).some(key => !allowed.has(key))) {
    return { valid: false, error: 'Profile contains unsupported fields.' }
  }

  const { displayName, bio, interests } = value
  if (typeof displayName !== 'string' || displayName.trim().length < 1 ||
      displayName.trim().length > 32 || /[<>]/u.test(displayName)) {
    return { valid: false, error: 'Display name must be 1–32 characters.' }
  }
  if (typeof bio !== 'string' || bio.length > 300 || /[<>]/u.test(bio)) {
    return { valid: false, error: 'Bio must be 300 characters or fewer.' }
  }
  if (!Array.isArray(interests) || interests.length > 10 ||
      interests.some(item => typeof item !== 'string' || item.trim().length < 1 ||
        item.trim().length > 36 || /[<>]/u.test(item))) {
    return { valid: false, error: 'Choose up to 10 valid interests.' }
  }
  return {
    valid: true,
    value: {
      displayName: displayName.trim(),
      bio: bio.trim(),
      interests: [...new Set(interests.map(item => item.trim()))],
    },
  }
}
