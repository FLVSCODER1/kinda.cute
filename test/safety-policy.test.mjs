import test from 'node:test'
import assert from 'node:assert/strict'
import { createSafetyPolicy } from '../server/safety-policy.mjs'
import { defaultNotificationPreferences, notificationAllowed } from '../server/notifications.mjs'

test('blocking is symmetric and reports remain queued in a restricted local policy', () => {
  const safety = createSafetyPolicy()
  assert.equal(safety.canInteract('a', 'b'), true)
  assert.equal(safety.block('a', 'b'), true)
  assert.equal(safety.canInteract('b', 'a'), false)
  assert.equal(safety.block('a', 'a'), false)
  assert.equal(safety.unblock('b', 'a'), true)
  assert.equal(safety.canInteract('a', 'b'), true)

  const id = safety.report({ reporter: 'a', subject: 'b', category: 'harassment', text: 'fixture', severity: 'urgent' })
  assert.equal(id, '1')
})

test('notifications default to quiet hours and reject muted or private categories', () => {
  assert.equal(notificationAllowed(defaultNotificationPreferences, 'matches', 21 * 60), true)
  assert.equal(notificationAllowed(defaultNotificationPreferences, 'matches', 23 * 60), false)
  assert.equal(notificationAllowed({ ...defaultNotificationPreferences, muteAll: true }, 'matches', 12 * 60), false)
  assert.equal(notificationAllowed({ ...defaultNotificationPreferences, globalPrivacy: true }, 'messages', 12 * 60), false)
  assert.equal(notificationAllowed({
    ...defaultNotificationPreferences,
    categories: { matches: false, messages: true, checkins: true },
  }, 'matches', 12 * 60), false)
})
