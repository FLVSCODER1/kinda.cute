import test from 'node:test'
import assert from 'node:assert/strict'
import { draft, review } from '../public/customize.mjs'
import {
  startDemo,
  choose,
  settle,
  undo,
  finish,
  next,
  advance,
  releaseDay,
  remaining,
} from '../public/deck.mjs'
test('two photos and a prompt precede simulated approval, only cover changes require another check', () => {
  const p = { ...draft(), photos: ['a'] }
  assert.match(review(p), /2–6/)
  p.photos.push('b')
  assert.match(review(p), /prompt/)
  p.answers = ['test']
  assert.match(review(p), /selfie/)
  p.checkedCover = 'a'
  assert.match(review(p), /awaiting/)
  p.approved = [...p.photos]
  assert.match(review(p), /approved/)
  p.photos.push('c')
  assert.match(review(p), /awaiting/)
  assert.deepEqual(p.approved, ['a', 'b'])
  p.photos.reverse()
  assert.match(review(p), /selfie/)
})
test('4:30 Central drop handles daylight and standard time', () => {
  for (const t of ['2026-12-19T22:30Z', '2027-07-25T21:30Z']) {
    const at = new Date(t)
    assert.equal(releaseDay(at) - releaseDay(new Date(+at - 1)), 1)
  }
})
test('undo cancels an individual like or pass and mutual results wait ten seconds', () => {
  const d = startDemo(10)
  choose(d, 0, 'like', 0, { target: 'Photo' })
  choose(d, 1, 'pass', 1)
  assert.equal(finish(d), false)
  assert.equal(undo(d, 1, 10000), true)
  settle(d, 9999)
  assert.equal(d.likes.size, 0)
  assert.equal(undo(d, 0, 10000), false)
  settle(d, 10000)
  assert.deepEqual(d.likes.get(0), { target: 'Photo' })
  assert.equal(remaining(d.pack), 3)
  assert.equal(choose(d, 0, 'like', 12000), false)
})
test('only unviewed leftovers take priority after exhausting likes', () => {
  const d = startDemo(10)
  for (const i of [0, 1, 2, 3]) choose(d, i, 'like', 0)
  d.pack.viewed.push(4)
  d.pack.seen.push(6)
  settle(d, 10000)
  finish(d)
  assert.deepEqual(d.priority, [5, 6])
  advance(d, 11)
  assert.deepEqual(d.ids.slice(0, 2), [5, 6])
  assert.equal(d.history.get(4), 40)
  assert.ok(d.ids.every((i) => i > 4))
  assert.equal(remaining(d.pack), 4)
})
test('oldest first, retain partial decisions, no duplicate cards, ten likes with two earned bonuses', () => {
  const d = startDemo(10)
  choose(d, 1, 'hide', 0)
  settle(d, 10000)
  advance(d, 11)
  assert.equal(next(d), false)
  assert.equal(d.pack.choices[1], 'pass')
  advance(d, 13)
  assert.equal(d.packDay, 12)
  assert.equal(remaining(d.pack), 5)
  const first = d.ids
  for (const id of first.slice(0, 5)) assert.ok(choose(d, id, 'like', 0))
  d.pack.viewed.push(...first)
  settle(d, 10000)
  finish(d)
  assert.ok(next(d))
  assert.equal(remaining(d.pack), 5)
  assert.ok(d.ids.every((id) => !first.includes(id) && id !== 1))
  assert.equal(d.history.get(1), Infinity)
})

import { fit, sample } from '../public/customize.mjs'
test('dealbreakers precede sample ranking and private answers never appear in reasons', () => {
  const p = draft()
  p.faith = sample(0).faith
  p.rules[1] = 'Dealbreaker'
  p.traits = sample(0).answers.map((n) => [n, 1])
  assert.equal(fit(p, 1), null)
  assert.equal(fit(p, 0).facts.length, 2)
  assert.ok(!fit(p, 0).facts.join(' ').includes(p.faith))
  const d = startDemo(1)
  finish(d)
  advance(d, 2, (id) => fit(p, id)?.points ?? -Infinity)
  assert.ok(d.ids.every((id) => sample(id).faith === p.faith))
  p.range = '15'
  p.rules[2] = 'Dealbreaker'
  assert.equal(fit(p, 0), null)
})
