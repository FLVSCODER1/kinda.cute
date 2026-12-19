import { test } from 'node:test'
import assert from 'node:assert/strict'
import { profiles, fresh, decide, remaining } from '../public/deck.mjs'

test('all modes use the same four likes for seven sample cards', () => {
  const state = fresh()
  assert.equal(profiles.length, 7)
  for (const [id, mode] of ['pack', 'swipe', 'grid', 'pack'].entries()) {
    state.mode = mode
    assert.equal(decide(state, id, 'like'), true)
    assert.equal(remaining(state), 3 - id)
  }
  assert.equal(decide(state, 4, 'like'), false)
  assert.equal(decide(state, 4, 'pass'), true)
  assert.equal(remaining(state), 0)
})

test('rejects duplicate actions and invalid identifiers without changing other cards', () => {
  const state = fresh()
  assert.equal(decide(state, 0, 'pass'), true)
  assert.equal(decide(state, 0, 'like'), false)
  assert.equal(decide(state, 2, 'send'), false)
  for (const id of [-1, 7, NaN, '1', 2.5]) assert.equal(decide(state, id, 'like'), false)
  assert.deepEqual(state.choices, { 0: 'pass' })
  assert.deepEqual(fresh().choices, {})
})
