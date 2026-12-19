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
  ['Noa', 'Music', 'E guitar', 'I take playlist names way too seriously.', '#a8d9ff', 'cloud'],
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
  return { opened: false, viewed: [], seen: [], choices: {}, mode: 'pack' }
}
export function remaining(state) {
  return limit + (state.bonus || 0) - Object.values(state.choices).filter((value) => value === 'like').length
}
export function decide(state, id, decision) {
  if (
    !Number.isInteger(id) ||
    !roster[id] ||
    (id >= 7 && !state.extended) ||
    Object.hasOwn(state.choices, id)
  )
    return false
  if (!['like', 'pass'].includes(decision) || (decision === 'like' && remaining(state) <= 0)) return false
  state.choices[id] = decision
  return true
}

// Additional fictional cards for stacked packs. The original seven stay first.
export const roster = [
  ...profiles,
  ...[
    ['June', 'Coding', 'Running', 'My side project is a running playlist generator.'],
    ['Theo', 'Chess', 'Books', 'My opening move is always the same.'],
    ['Rio', 'Hiking', 'Piano', 'I collect sounds on walks.'],
    ['Ali', 'Dance', 'Cooking', 'My kitchen doubles as a dance floor.'],
    ['Robin', 'Robotics', 'Gaming', 'Ask me about my tiny robot.'],
    ['Blair', 'Basketball', 'Reading', 'I keep score with a bookmark.'],
    ['Max', 'Volleyball', 'Writing', 'I write play-by-plays for fun.'],
    ['Ari', 'Photography', 'Cooking', 'I take pictures before anyone eats.'],
    ['Ash', 'Skating', 'Dance', 'The rink is my happy place.'],
    ['Lou', 'Art', 'Hiking', 'Watercolors always come along.'],
    ['Sky', 'Music', 'Tennis', 'I make playlists for practice.'],
    ['Jay', 'Movies', 'Chess', 'I always spot the plot twist.'],
    ['Drew', 'Writing', 'Piano', 'I write little songs.'],
    ['Kit', 'Soccer', 'Robotics', 'My robot is learning to kick.'],
  ].map(([n, a, b, t], i) => [n, a, b, t, ...profiles[i % 7].slice(4)]),
]

export function releaseDay(now = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Chicago',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      hourCycle: 'h23',
    })
      .formatToParts(now)
      .map((x) => [x.type, Number(x.value)]),
  )
  return (
    Date.UTC(parts.year, parts.month - 1, parts.day) / 86400000 - Number(parts.hour * 60 + parts.minute < 990)
  )
}
export function season(day) {
  const d = new Date(day * 86400000),
    m = d.getUTCMonth() + 1
  return { 2: 'Valentine', 4: 'Prom', 5: 'Prom', 9: 'Homecoming', 10: 'Halloween', 12: 'Winter' }[m] || ''
}
export function startDemo(day = releaseDay()) {
  return {
    day,
    packDay: day,
    ids: profiles.map((_, i) => i),
    pack: fresh(),
    weights: new Map(),
    history: new Map(),
    priority: [],
    likes: new Map(),
    pending: new Map(),
    bonus: 0,
    bank: 0,
  }
}
export function choose(d, id, kind, now, reaction = {}) {
  if (d.done || !d.ids.includes(id) || !['pass', 'like', 'hide'].includes(kind)) return false
  if (!decide(d.pack, id, kind === 'hide' ? 'pass' : kind)) return false
  d.pending.set(id, { kind, until: now + 10000, reaction })
  return true
}
export function undo(d, id, now) {
  if (!(d.pending.get(id)?.until > now)) return false
  d.pending.delete(id)
  delete d.pack.choices[id]
  return true
}
export function settle(d, now) {
  for (const [id, x] of d.pending) {
    if (x.until > now) continue
    d.pending.delete(id)
    for (const topic of roster[id].slice(1, 3)) {
      d.weights.set(topic, (d.weights.get(topic) || 0) + (x.kind === 'like' ? 1 : -0.5))
    }
    if (x.kind === 'like') d.likes.set(id, x.reaction)
    d.history.set(id, x.kind === 'pass' ? d.day + 30 : Infinity)
  }
}
export function finish(d) {
  if (d.pending.size || d.done) return false
  for (const id of d.ids) {
    if (d.pack.choices[id]) continue
    if (d.pack.viewed.includes(id)) d.history.set(id, d.day + 30)
    else if (!remaining(d.pack)) d.priority.push(id)
  }
  // Spend a bonus first so an unused base like can roll forward once.
  if (d.ids.length && remaining(d.pack)) d.bank = Math.min(2, d.bank + 1)
  d.done = true
  return true
}
export function next(d, rank = () => 0) {
  if (!d.done || d.packDay >= d.day) return false
  d.packDay = Math.max(d.day - 1, d.packDay + 1)
  d.bonus = Number(d.bank > 0)
  d.bank -= d.bonus
  const eligible = roster
    .map((_, i) => i)
    .filter((i) => !(d.history.get(i) > d.day) && Number.isFinite(rank(i)))
  const score = (i) =>
    (d.priority.includes(i) ? 1000 : d.ids.includes(i) ? -200 : 0) + (mutual.has(i) ? 100 : 0) + rank(i)
  d.ids = eligible.sort((a, b) => score(b) - score(a) || a - b).slice(0, 7)
  d.priority = d.priority.filter((i) => !d.ids.includes(i))
  d.pack = { ...fresh(), extended: true, bonus: d.bonus }
  d.done = false
  return true
}
export function advance(d, day, rank) {
  if (day <= d.day || d.pending.size) return false
  const missed = Math.max(0, day - d.packDay - 2)
  d.day = day
  if (d.day - d.packDay > 1) {
    finish(d)
    d.bank = Math.min(2, missed + d.bank)
  }
  if (!d.ids.length) d.done = true
  if (d.done) next(d, rank)
  return true
}
