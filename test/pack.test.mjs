import test from 'node:test'
import assert from 'node:assert/strict'
import { pull, bindWrapper } from '../public/pack.mjs'

test('the tear scales with wrapper width and follows either direction', () => {
  assert.deepEqual(pull(65, 2, 200), { direction: 1, progress: 0.5, moved: true })
  assert.deepEqual(pull(-130, 0, 400), { direction: -1, progress: 0.5, moved: true })
  assert.equal(pull(600, 0, 200).progress, 1)
  assert.equal(pull(5, 3, 200).moved, false)
  assert.equal(pull(80, 90, 200).progress, 0)
})

test('short drags suppress the follow-up click, keyboard and fresh taps still work', () => {
  const listeners = {}
  const blank = () => {}
  const style = { removeProperty: blank }
  const packet = {
    offsetWidth: 200,
    style,
    parentElement: { style },
    classList: { remove: blank, contains: () => false },
    setPointerCapture: blank,
    addEventListener: (key, handler) => (listeners[key] = handler),
  }
  const opened = []
  bindWrapper(
    packet,
    (direction) => opened.push(direction),
    () => false,
  )
  function drag(dx) {
    const event = { pointerId: 1, isPrimary: true, button: 0, clientX: 100, clientY: 0 }
    listeners.pointerdown(event)
    listeners.pointerup({ ...event, clientX: 100 + dx })
  }
  function blocked(detail) {
    let stopped = false
    listeners.click({ detail, stopPropagation: () => (stopped = true) })
    return stopped
  }
  drag(25)
  assert.equal(blocked(1), true)
  assert.equal(blocked(0), false)
  drag(2)
  assert.equal(blocked(1), false)
  drag(-90)
  drag(90)
  assert.deepEqual(opened, [-1, 1])
})
