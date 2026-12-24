import test from 'node:test'
import assert from 'node:assert/strict'
import { expired, sweep } from '../scripts/retention.mjs'

test('retention never removes incomplete closures or open cases', () => {
  for (const expiry of [null, undefined, 0, -1, 51, '30', NaN]) {
    assert.equal(expired({ expiresAt: expiry }, 50), false)
  }
  assert.equal(expired({ state: 'erasing', expiresAt: new Date(40) }, 50, 'closed'), false)
  assert.equal(expired({ state: 'open', expiresAt: 40 }, 50, 'reviewed'), false)
  assert.equal(expired({ status: 'pending', expiresAt: { toMillis: () => 50 } }, 50, 'pending'), true)
})

test('sweep is dry by default and rechecks evidence after replacement', async () => {
  const old = { expiresAt: 45, status: 'pending' }
  const ref = { collection: () => ({ doc: id => id }) }
  let current = old
  const deleted = []
  const db = {
    collection(name) {
      return {
        where() { return this }, select() { return this }, limit() { return this },
        get() { return { docs: name === 'enrollmentReviews' ? [{ ref, data: () => old }] : [] } },
      }
    },
    runTransaction: work => work({ get: () => ({ data: () => current }), delete: r => deleted.push(r) }),
  }
  assert.equal((await sweep(db, { now: 50 })).enrollmentReviews.count, 1)
  current = { ...old, expiresAt: 99 }
  await sweep(db, { now: 50, apply: true })
  assert.deepEqual(deleted, [])
  current = old
  await sweep(db, { now: 50, apply: true })
  assert.deepEqual(deleted, ['0','1','2',ref])
})
