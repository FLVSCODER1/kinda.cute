import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { roster, startDemo } from '../public/deck.mjs'
import { build } from '../scripts/build.mjs'

const demoFiles = [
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
  'photo.mjs',
  'preferences.mjs',
  'safety.mjs',
  'samples.html',
  'samples.mjs',
]
const appFiles = [
  'app.css',
  'app-icon-192.png',
  'app-icon-512.png',
  'app-icon.svg',
  'app.mjs',
  'interests.mjs',
  'index.html',
  'manifest.webmanifest',
  'pack.mjs',
  'photo.mjs',
  'safety.mjs',
  'service-worker.js',
]

test('public build includes account creation; synthetic demo stays in protected previews', async (t) => {
  const out = await mkdtemp(join(tmpdir(), 'kinda-test-'))
  t.after(() => rm(out, { recursive: true, force: true }))
  for (const environment of ['production', undefined, 'development', 'Preview']) {
    await build(out, 'preview')
    assert.deepEqual(
      (await readdir(out)).sort(),
      [
        ...demoFiles,
        'app-icon-192.png',
        'app-icon-512.png',
        'app-icon.svg',
        'manifest.webmanifest',
        'service-worker.js',
        'enrollment.mjs',
        'lab.html',
        'lab.mjs',
        'practice.html', 'practice.css', 'practice.mjs', 'fixture.mjs',
      ].sort(),
    )
    assert.match(await readFile(join(out, 'lab.html'), 'utf8'), /lab\.mjs/)
    assert.match(await readFile(join(out, 'practice.mjs'), 'utf8'), /practiceRequest as fetch/)
    assert.match(await readFile(join(out, 'index.html'), 'utf8'), /practice\.html/)
    await build(out, environment)
    assert.deepEqual((await readdir(out)).sort(), [...appFiles].sort())
    const landing = await readFile(join(out, 'index.html'), 'utf8')
    assert.match(landing, /Sign in/)
    assert.match(landing, /id="install" type="button">Install app/)
    assert.match(landing, /id="account-email"/)
    assert.match(landing, /id="account-password"/)
    assert.match(landing, /id="account-mode"/)
    assert.match(landing, /id="profile-form"/)
    const styles = await readFile(join(out, 'app.css'), 'utf8')
    assert.match(styles, /\.account-form input,\s*\.account-form textarea\s*\{[\s\S]*width: 100%/)
    assert.match(styles, /\.account-form\s*\{[\s\S]*margin-inline: auto/)
    assert.match(styles, /\.account-form textarea\s*\{[\s\S]*resize: vertical/)
    assert.match(landing, /id="daily-seven-panel"/)
    assert.match(landing, /id="edit-profile"/)
    assert.match(landing, /id="foil"/)
    assert.match(landing, /id="open-today"/)
    assert.match(landing, /id="reveal-all"/)
    assert.doesNotMatch(landing, /fixture\.mjs|practice\.html/)
    assert.match(landing, /id="prompt-editor"/)
    assert.match(landing, /hidden id="start-verification"/)
    assert.match(styles, /\[hidden\] \{ display: none !important; \}/)
    for (const view of ['me', 'review', 'pack']) {
      assert.ok(landing.includes('data-view="' + view + '"'))
      assert.ok(landing.includes('id="' + view + '-view"'))
    }
    assert.match(landing, /id="verification-capture"/)
    assert.match(landing, /capture="user"/)
    assert.match(landing, /id="review-panel"/)
    assert.match(await readFile(join(out, 'app.mjs'), 'utf8'), /\/api\/daily-seven/)
    assert.match(await readFile(join(out, 'app.mjs'), 'utf8'), /\/api\/verification-review/)
    assert.doesNotMatch(landing, /\bMia\b|\bEli\b|\bJules\b|\bKai\b/)
    const manifest = JSON.parse(await readFile(join(out, 'manifest.webmanifest'), 'utf8'))
    assert.equal(manifest.display, 'standalone')
    assert.doesNotMatch(manifest.description, /demo|fictional/i)
    assert.ok(manifest.icons.some((icon) => icon.src === '/app-icon.svg'))
    assert.ok(manifest.icons.some((icon) => icon.src === '/app-icon-192.png' && icon.sizes === '192x192'))
    assert.ok(manifest.icons.some((icon) => icon.src === '/app-icon-512.png' && icon.sizes === '512x512'))
    for (const size of [192, 512]) {
      const icon = await readFile(join(out, `app-icon-${size}.png`))
      assert.equal(icon.subarray(0, 8).toString('hex'), '89504e470d0a1a0a')
      assert.equal(icon.readUInt32BE(16), size)
      assert.equal(icon.readUInt32BE(20), size)
    }
    const worker = await readFile(join(out, 'service-worker.js'), 'utf8')
    assert.match(worker, /kinda-app-shell-v11/)
    assert.match(worker, /self\.skipWaiting\(\)/)
    assert.doesNotMatch(worker, /samples\.mjs|deck\.mjs/)
    assert.ok(worker.includes("url.pathname.startsWith('/api/')"))
    for (const file of appFiles) {
      const source = await readFile(join(out, file), 'utf8')
      if (file === 'index.html') assert.equal(source, await readFile(new URL('../public/closed.html', import.meta.url), 'utf8'))
      if (file === 'app.css') assert.equal(source, await readFile(new URL('../public/closed.css', import.meta.url), 'utf8'))
      if (file === 'app.mjs') assert.equal(source, await readFile(new URL('../public/closed.mjs', import.meta.url), 'utf8'))
    }
    assert.match(await readFile(join(out, 'index.html'), 'utf8'), /src="\/app\.mjs"/)
  }
})

test('preview app shell caches only its static bundle and never intercepts APIs', async (t) => {
  const out = await mkdtemp(join(tmpdir(), 'kinda-pwa-preview-'))
  t.after(() => rm(out, { recursive: true, force: true }))
  await build(out, 'preview')
  const worker = await readFile(join(out, 'service-worker.js'), 'utf8')
  assert.match(worker, /\/deck\.mjs/)
  assert.ok(worker.includes("url.pathname.startsWith('/api/')"))
  assert.match(worker, /request\.method !== 'GET'/)
  assert.match(worker, /url\.origin !== self\.location\.origin/)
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
  await build(out, 'preview')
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
