import { hasContact } from './safety.mjs'

export const suggestions = [
  'Photography',
  'Music',
  'Tennis',
  'Gaming',
  'Skating',
  'Cooking',
  'Robotics',
  'Reading',
  'Guitar',
  'Movies',
  'Art',
  'Basketball',
  'Coding',
  'Soccer',
  'Fitness',
  'Dance',
  'Chess',
  'Hiking',
  'Piano',
  'Writing',
  'Volleyball',
  'Pickleball',
  'Fashion',
  'Singing',
]
export function key(term) {
  return term
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[-_‐–—\s]+/gu, ' ')
    .trim()
}
export function clean(value) {
  if (typeof value !== 'string') return ''
  const term = value.trim()
  if (
    term.length > 36 ||
    !/[\p{L}\p{N}]/u.test(term) ||
    hasContact(term) ||
    /\d{6}/u.test(term) ||
    /[<>\p{Cc}\p{Cf}]/u.test(term)
  )
    return ''
  return term
}
