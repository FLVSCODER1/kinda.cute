import test from 'node:test'
import assert from 'node:assert/strict'
import { cardText, hasContact } from '../public/safety.mjs'
import { draft, review } from '../public/customize.mjs'
import { clean } from '../public/interests.mjs'
import endpoint from '../api/interest-matches.mjs'

const blocked = [
  '(202) 555-0142',
  '２０２.５５５.０１４２',
  'example.invalid/path',
  'example。com',
  'name＠example.invalid',
  'snap: sample',
  'in\u200bsta: sample',
  'SMS:555',
]

test('flag likely contact details without showing them on profile cards', () => {
  for (const text of blocked) {
    assert.ok(hasContact(text), text)
    assert.equal(cardText(text), '')
  }
})

test('keep original hobby terms, short numbers and ordinary punctuation', () => {
  for (const text of [
    'Node.js',
    '3-on-3 basketball',
    'Formula 1',
    'I play bass. You?',
    'Fútbol',
    'Class of 2027',
    'I like film 🎬',
  ]) {
    assert.equal(cardText(' ' + text + ' '), text)
    assert.equal(clean(text), text)
  }
})

test('the editor and interest API reject the same contact patterns', async () => {
  for (const text of blocked) {
    assert.equal(clean(text), '')
    const response = await endpoint.fetch(
      new Request('https://demo.invalid/api/interest-matches', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(text),
      }),
    )
    assert.equal(response.status, 400)
    assert.equal(await response.json(), null)
  }
})

function fixture() {
  return {
    ...draft(),
    photos: ['cover', 'second'],
    checkedCover: 'cover',
    approved: ['cover', 'second'],
    answers: ['Drawing'],
  }
}

test('flagged fields cannot pass review even when another answer is valid', () => {
  for (const patch of [
    { name: blocked[0] },
    { bio: blocked[2] },
    { answers: ['Drawing', blocked[5]] },
    { explanation: blocked[4] },
  ]) {
    assert.match(review({ ...fixture(), ...patch }), /contact details/)
  }
  assert.match(review(fixture()), /approved/)
})

test('even an already checked photo cannot fill two slots', () => {
  for (const photos of [
    ['cover', 'cover'],
    ['cover', 'second', 'second'],
  ]) {
    assert.match(review({ ...fixture(), photos, approved: photos }), /different photos/)
  }
})
