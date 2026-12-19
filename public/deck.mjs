export const profiles = [
  [
    'Mia',
    'Guitar',
    'Photography',
    'I can play the first 20 seconds of pretty much any song.',
    '#ffc0ce',
    'flower',
  ],
  [
    'Eli',
    'Movies',
    'Tennis',
    'My ideal Friday involves a terrible movie and very good popcorn.',
    '#a9dfce',
    'frog',
  ],
  ['Jules', 'Art', 'Music', 'I draw people’s pets as medieval royalty.', '#cbbaff', 'cat'],
  [
    'Kai',
    'Photography',
    'Skating',
    'My camera roll is 90% sunsets and one very blurry kickflip.',
    '#ffcf94',
    'sun',
  ],
  ['Noa', 'Music', 'Guitar', 'I take playlist names way too seriously.', '#a8d9ff', 'cloud'],
  [
    'Sam',
    'Tennis',
    'Art',
    'I’ll make you a custom sticker if you teach me a decent serve.',
    '#ffb5a4',
    'bear',
  ],
  ['Alex', 'Movies', 'Skating', 'I rate every movie by how good the end credits song is.', '#d4eaa2', 'star'],
]
export const mutual = new Set([0, 3, 5])
export const limit = 4
export function fresh() {
  return { opened: false, seen: [], choices: {}, interests: ['Guitar', 'Movies', 'Art'], mode: 'pack' }
}
export function remaining(state) {
  return limit - Object.values(state.choices).filter((value) => value === 'like').length
}
export function decide(state, id, decision) {
  if (!Number.isInteger(id) || !profiles[id] || Object.hasOwn(state.choices, id)) return false
  if (!['like', 'pass'].includes(decision) || (decision === 'like' && remaining(state) <= 0)) return false
  state.choices[id] = decision
  return true
}
