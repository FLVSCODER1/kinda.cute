import test from 'node:test'
import assert from 'node:assert/strict'
import handler from '../api/interest-matches.mjs'
import { matchKey, findOverlaps } from '../server/interest-model.mjs'
import { connections } from '../public/editor.mjs'
import { clean } from '../public/interests.mjs'

test('aliases and unseen phrasing share a key in both directions', () => {
  for (const term of [
    'bAss',
    'e guitar',
    'E-Guitar',
    'I play the bass',
    'Electric guitars',
    'lead guitars',
  ]) {
    assert.equal(matchKey(term), matchKey('Guitar'), term)
  }
  assert.equal(matchKey('hoops'), matchKey('basketball'))
  assert.equal(matchKey('Fútbol'), matchKey('soccer'))
  assert.equal(matchKey('photographer'), matchKey('taking photos'))
})

test('qualifiers disambiguate hobbies and unknown labels still match each other', () => {
  for (const term of ['sea bass', 'bass fishing', 'bass drum', 'Guitar Hero'])
    assert.notEqual(matchKey(term), matchKey('Guitar'), term)
  assert.equal(matchKey('bass fishing'), matchKey('angling'))
  assert.notEqual(matchKey('table tennis'), matchKey('Tennis'))
  assert.deepEqual(
    findOverlaps('Clay sculpting', [['clay-sculpting'], ['clay painting'], ['CLAY  sculpting']]),
    [
      [0, 0],
      [2, 0],
    ],
  )
})

test('preserve original words, deduplicate overlaps and prefer exact labels offline', () => {
  const label = clean('  bAss  ')
  assert.equal(label, 'bAss')
  assert.equal(clean('e  Guitar'), 'e  Guitar')
  const tags = [
    {
      label,
      matches: [
        [0, 0],
        [4, 1],
      ],
    },
  ]
  assert.deepEqual(connections(tags, 0, ['Guitar', 'Photography']), ['bAss ↔ Guitar'])
  assert.deepEqual(connections(tags, 4, ['Music', 'E guitar']), ['bAss ↔ E guitar'])
  tags.push({ label: 'Guitar', matches: [] })
  assert.deepEqual(connections(tags, 0, ['Guitar', 'Photography']), ['Guitar'])
  assert.deepEqual(connections(tags, 1, ['Movies', 'Tennis']), [])
})

function send(body, headers = {}) {
  return handler.fetch(
    new Request('https://demo.invalid/api/interest-matches', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body,
      duplex: 'half',
    }),
  )
}

test('return only fictional card and interest positions, never the private key or input', async () => {
  const r = await send('"bAss"')
  assert.equal(r.status, 200)
  assert.equal(r.headers.get('cache-control'), 'no-store')
  assert.deepEqual(await r.json(), [
    [0, 0],
    [4, 1],
  ])
  assert.deepEqual(await (await send('"bass fishing"')).json(), [])
})

test('reject malformed input, contact details, extra fields and cross-site requests', async () => {
  for (const value of [
    null,
    {},
    ['guitar'],
    { bio: 'demo' },
    '',
    '@handle',
    'https://example.invalid',
    '1234567',
    '<script>',
    'a'.repeat(37),
  ]) {
    assert.equal((await send(JSON.stringify(value))).status, 400)
  }
  assert.equal((await send('{')).status, 400)
  assert.equal((await send('"bass"', { 'Content-Type': 'text/plain' })).status, 415)
  assert.equal((await send('"bass"', { 'Sec-Fetch-Site': 'cross-site' })).status, 403)
  assert.equal((await handler.fetch(new Request('https://demo.invalid/'))).status, 405)
})

test('cap the request even with a missing or misleading content length', async () => {
  assert.equal((await send('"bass"', { 'Content-Length': '513' })).status, 413)
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(500).fill(32))
      controller.enqueue(new Uint8Array(13).fill(32))
      controller.close()
    },
  })
  assert.equal((await send(stream, { 'Content-Length': '1' })).status, 413)
})
