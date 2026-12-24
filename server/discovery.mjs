import { clean, key } from '../public/interests.mjs'
import { hasContact } from '../public/safety.mjs'
import { matchKey } from './interest-model.mjs'
import { ageAt, eligibility, peerEligible } from '../src/eligibility.mjs'

export const DISCOVERY_WEIGHTS = Object.freeze({
  exactInterest: 3,
  relatedInterest: 1,
})

const photoPattern = /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/u

function candidateProfile(value) {
  if (!value || typeof value !== 'object' ||
      typeof value.displayName !== 'string' || value.displayName.trim().length < 1 ||
      value.displayName.trim().length > 32 || /[<>]/u.test(value.displayName) ||
      hasContact(value.displayName) ||
      typeof value.bio !== 'string' || value.bio.length > 300 ||
      /[<>]/u.test(value.bio) || hasContact(value.bio) ||
      !Array.isArray(value.interests) || value.interests.length > 12 ||
      value.interests.some(item => typeof item !== 'string' || item.trim().length < 1 ||
        item.trim().length > 36 || clean(item) !== item.trim() || hasContact(item)) ||
      typeof value.photo !== 'string' || value.photo.length > 700 * 1024 ||
      !photoPattern.test(value.photo)) return null

  return {
    displayName: value.displayName.trim(),
    bio: value.bio,
    interests: value.interests,
    photo: value.photo,
  }
}

function score(viewerInterests, candidateInterests) {
  const viewerLabels = new Set(viewerInterests.map(key))
  const viewerTopics = new Set(viewerInterests.map(matchKey))
  let exact = 0
  let related = 0
  for (const interest of candidateInterests) {
    const label = key(interest)
    if (viewerLabels.has(label)) exact += 1
    else if (viewerTopics.has(matchKey(interest))) related += 1
  }
  return exact * DISCOVERY_WEIGHTS.exactInterest +
    related * DISCOVERY_WEIGHTS.relatedInterest
}

export function rankDailySeven(viewer, candidates, now, excludedUids = new Set()) {
  if (!viewer || eligibility(viewer.evidence, now) !== 'review' ||
      !Array.isArray(viewer.profile?.interests) || !Array.isArray(candidates)) return []

  return candidates.flatMap(candidate => {
    if (!candidate || candidate.uid === viewer.uid ||
        excludedUids.has(candidate.uid) ||
        candidate.optedIn !== true ||
        candidate.moderationStatus !== 'approved' ||
        eligibility(candidate.evidence, now) !== 'review' ||
        !peerEligible(viewer.evidence, candidate.evidence, now)) return []
    const profile = candidateProfile(candidate.profile)
    if (!profile) return []
    return [{
      uid: candidate.uid,
      ...profile,
      age: ageAt(candidate.evidence.birthDate, now),
      score: score(viewer.profile.interests, profile.interests),
      tieBreak: candidate.uid,
    }]
  }).sort((left, right) =>
    right.score - left.score || left.tieBreak.localeCompare(right.tieBreak),
  ).slice(0, 7).map(profile => ({
    uid: profile.uid,
    displayName: profile.displayName,
    bio: profile.bio,
    interests: profile.interests,
    photo: profile.photo,
    age: profile.age,
  }))
}
