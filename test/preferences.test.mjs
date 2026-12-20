import test from 'node:test'
import assert from 'node:assert/strict'
import { loadDisplay, saveDisplay, clearDisplay } from '../public/preferences.mjs'

function fixture() {
  const data = new Map()
  const storage = () => ({
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
    removeItem: (key) => data.delete(key),
  })
  return { data, storage }
}

test('only the three display preferences round trip for each mode', () => {
  const { data, storage } = fixture()
  assert.equal(loadDisplay(storage), null)
  for (const mode of ['pack', 'swipe', 'grid']) {
    const display = { mode, dark: mode === 'pack', reduce: mode === 'grid' }
    assert.ok(saveDisplay({ ...display, bio: 'fixture', photos: ['x'], likes: [1] }, storage))
    assert.deepEqual([...data.values()], [JSON.stringify(display)])
    assert.deepEqual(loadDisplay(storage), display)
  }
})

test('malformed or unsupported settings fall back and invalid writes are rejected', () => {
  const { data, storage } = fixture()
  for (const value of [
    '{',
    'null',
    '[]',
    '{"mode":"grid","dark":"true","reduce":false}',
    '{"mode":"bad","dark":true,"reduce":false}',
  ]) {
    data.set('kinda.display.v1', value)
    assert.equal(loadDisplay(storage), null)
    assert.equal(saveDisplay({ mode: 'invalid' }, storage), false)
    assert.equal(data.get('kinda.display.v1'), value)
  }
})

test('storage access denial and failed writes do not interrupt the demo', () => {
  const denied = () => {
    throw new Error('unavailable')
  }
  for (const storage of [denied, () => ({ getItem: denied, setItem: denied, removeItem: denied })]) {
    assert.equal(loadDisplay(storage), null)
    assert.equal(saveDisplay({ mode: 'pack', dark: false, reduce: true }, storage), false)
    assert.equal(clearDisplay(storage), false)
  }
})

test('reset removes only the demo display key', () => {
  const { data, storage } = fixture()
  data.set('other', 'untouched')
  saveDisplay({ mode: 'grid', dark: true, reduce: false }, storage)
  assert.ok(clearDisplay(storage))
  assert.equal(loadDisplay(storage), null)
  assert.deepEqual([...data], [['other', 'untouched']])
})
