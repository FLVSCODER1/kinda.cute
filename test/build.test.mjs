import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { roster, startDemo } from '../public/deck.mjs'
import { build } from '../scripts/build.mjs'

const publicFiles = [
  'app.css',
  'app.mjs',
  'art.mjs',
  'customize.mjs',
  'deck.mjs',
  'editor.css',
  'editor.mjs',
  'index.html',
  'interests.mjs',
  'pack.mjs',
  'preferences.mjs',
  'safety.mjs',
  'samples.html',
  'samples.mjs',
]

test('public demo survives a rebuild without the protected lab or server files', async (t) => {
  const out = await mkdtemp(join(tmpdir(), 'kinda-test-'))
  t.after(() => rm(out, { recursive: true, force: true }))
  for (const environment of ['production', undefined, 'development', 'Preview']) {
    await build(out, 'preview')
    assert.deepEqual(
      (await readdir(out)).sort(),
      [...publicFiles, 'enrollment.mjs', 'lab.html', 'lab.mjs'].sort(),
    )
    assert.match(await readFile(join(out, 'lab.html'), 'utf8'), /lab\.mjs/)
    await build(out, environment)
    assert.deepEqual((await readdir(out)).sort(), publicFiles)
    for (const file of publicFiles) {
      const source = await readFile(join(out, file), 'utf8')
      if (file !== 'samples.mjs')
        assert.equal(source, await readFile(new URL('../public/' + file, import.meta.url), 'utf8'))
      let visible = source
      if (file === 'editor.mjs')
        visible = source.replace("fetch('/api/interest-matches',", 'interestRequest(')
      if (file === 'preferences.mjs')
        visible = source.replace('() => window.localStorage', '() => displayStore')
      assert.doesNotMatch(
        visible,
        /<form\b|\b(fetch|WebSocket|XMLHttpRequest|sendBeacon|localStorage|sessionStorage)\b|lab\.mjs/i,
      )
    }
    assert.match(await readFile(join(out, 'index.html'), 'utf8'), /src="\/app\.mjs"/)
  }
})

test('temporary gallery labels stock models and opens without replacing the demo', async () => {
  const html = await readFile(new URL('../public/samples.html', import.meta.url), 'utf8')
  const home = await readFile(new URL('../public/index.html', import.meta.url), 'utf8')
  assert.match(home, /href="\/samples\.html" target="_blank" rel="noopener"/)
  assert.match(html, /Fictional profiles/)
  assert.match(html, /The models are not members/)
  assert.doesNotMatch(html, /<script|<form|data-action=|<img[^>]+src="https?:/i)
  assert.equal(html.match(/<article\b/g).length, 3)
  assert.equal(html.match(/data:image\/webp;base64,/g).length, 6)
  assert.equal(html.match(/<h3>/g).length, 9)
})

test('the first demo pack uses all three gallery stories without changing the other four cards', async (t) => {
  const out = await mkdtemp(join(tmpdir(), 'kinda-cards-'))
  t.after(() => rm(out, { recursive: true, force: true }))
  await build(out, 'production')
  const { sampleCards } = await import(join(out, 'samples.mjs'))
  const names = startDemo(10).ids.map((id) => roster[id][0])
  assert.equal(names.length, 7)
  assert.deepEqual(
    names.filter((name) => sampleCards.has(name)),
    ['Mia', 'Eli', 'Jules'],
  )
  assert.equal(sampleCards.size, 3)
  for (const { cover, story } of sampleCards.values()) {
    assert.match(cover, /Stock portrait/)
    assert.match(cover, /data:image\/webp;base64,/)
    assert.match(story, /^<p>/)
    assert.equal(story.match(/<h3>/g).length, 3)
    assert.equal(story.match(/data:image\/webp;base64,/g).length, 1)
    assert.doesNotMatch(story, /<script|data-action=|<form|<a |<i>/i)
  }
})
