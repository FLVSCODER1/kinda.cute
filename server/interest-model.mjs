import { groups } from './hobby-examples.mjs'
import { key } from '../public/interests.mjs'

// Fit a nearest-neighbor text classifier once per worker. Word features anchor
// the subject and character trigrams cover spelling, plurals and punctuation.
function features(label) {
  const terms = new Set()
  for (const word of label.split(' ')) {
    terms.add('w:' + word)
    const padded = '^' + word + '$'
    for (let i = 0; i + 3 <= padded.length; i++) terms.add(padded.slice(i, i + 3))
  }
  return terms
}

const labels = new Map()
const counts = new Map()
const rows = []
for (const [id, examples] of groups.entries()) {
  for (const sample of examples) {
    const label = key(sample)
    labels.set(label, id)
    const terms = features(label)
    for (const term of terms) counts.set(term, (counts.get(term) ?? 0) + 1)
    rows.push({ id, terms })
  }
}
function vector(terms) {
  const weights = new Map()
  let length = 0
  for (const term of terms) {
    const weight = 1 + Math.log((rows.length + 1) / ((counts.get(term) ?? 0) + 1))
    weights.set(term, weight)
    length += weight ** 2
  }
  for (const [term, weight] of weights) weights.set(term, weight / Math.sqrt(length))
  return weights
}
const postings = new Map()
for (const { id, terms } of rows) {
  const example = { id }
  for (const [term, w] of vector(terms)) {
    if (!postings.has(term)) postings.set(term, [])
    postings.get(term).push([example, w])
  }
}

function predict(label) {
  if (label.length < 5) return undefined
  const scores = new Map()
  for (const [term, weight] of vector(features(label))) {
    for (const [row, value] of postings.get(term) ?? []) {
      scores.set(row, (scores.get(row) ?? 0) + weight * value)
    }
  }
  const best = new Map()
  for (const [row, score] of scores) best.set(row.id, Math.max(score, best.get(row.id) ?? 0))
  const [winner, runner] = [...best].sort((a, b) => b[1] - a[1])
  if (winner && winner[1] >= 0.72 && winner[1] - (runner?.[1] ?? 0) >= 0.12) return winner[0]
}

export function matchKey(value) {
  const full = key(value)
  const topic = full
    .replace(/^(?:i (?:love |like |play )?|my )?(?:playing |learning |practicing |watching |collecting )/, '')
    .replace(/^i (?:play|love|like) /, '')
    .replace(/^the /, '')
  const id = labels.get(full) ?? labels.get(topic) ?? predict(topic)
  return id === undefined ? 'literal:' + full : 'hobby:' + key(groups[id][0])
}

// Compare private keys. Return positions only, so the app keeps both original labels.
export function findOverlaps(label, profiles) {
  const target = matchKey(label)
  return profiles.flatMap((interests, person) =>
    interests.flatMap((term, slot) => (matchKey(term) === target ? [[person, slot]] : [])),
  )
}
