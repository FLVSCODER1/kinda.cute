import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { roster, startDemo } from '../public/deck.mjs'
import { build } from '../scripts/build.mjs'

const appFiles = [
  'private-editor.mjs',
  'account-cards.mjs', 'cards.css', 'art.mjs', 'pack.mjs', 'editor.mjs', 'editor.css', 'customize.mjs',
  'app.css',
  'app-icon-192.png',
  'app-icon-512.png',
  'app-icon.svg',
  'app.mjs',
  'interests.mjs',
  'index.html',
  'manifest.webmanifest',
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
        ...appFiles, 'deck.mjs', 'samples.html', 'samples.mjs',
        'enrollment.mjs',
        'lab.html',
        'lab.mjs',
      ].sort(),
    )
    assert.match(await readFile(join(out, 'lab.html'), 'utf8'), /lab\.mjs/)
    const preview = await readFile(join(out, 'index.html'), 'utf8')
    assert.equal(preview, await readFile(new URL('../public/closed.html', import.meta.url), 'utf8'))
    assert.match(await readFile(join(out, 'app.mjs'), 'utf8'), /sampleCards/)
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
    assert.match(landing, /id="profile-loading"/)
    assert.match(landing, /id="wrapper"/)
    assert.match(landing, /id="editor-host"/)
    assert.match(landing, /id="wrapper"/)
    assert.match(landing, /id="discovery"/)
    assert.doesNotMatch(await readFile(join(out, 'app.mjs'), 'utf8'), /sampleCards|deck\.mjs/)
    assert.match(landing, /hidden id="start-verification"/)
    assert.match(styles, /\[hidden\] \{ display: none !important; \}/)
    for (const view of ['me', 'settings', 'pack']) {
      assert.ok(landing.includes('data-view="' + view + '"'))
      assert.ok(landing.includes('id="' + view + '-view"'))
    }
    assert.doesNotMatch(landing, /data-view="review"/)
    for (const section of ['verification','notifications','support','deletion']) {
      assert.ok(landing.includes('id="' + section + '-settings"'))
    }
    assert.match(landing, /id="verification-capture"/)
    assert.match(landing, /capture="user"/)
    assert.doesNotMatch(landing, /id="review-panel"/)
    assert.match(await readFile(join(out, 'app.mjs'), 'utf8'), /\/api\/daily-seven/)
    assert.doesNotMatch(await readFile(join(out, 'app.mjs'), 'utf8'), /\/api\/verification-review/)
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
    assert.match(worker, /kinda-app-shell-v17-[0-9a-f]{16}/)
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

test('release and rollback generate repeatable, isolated offline caches within the initial transfer budget', async t => {
  const { gzipSync } = await import('node:zlib')
  const out = await mkdtemp(join(tmpdir(), 'kinda-release-'))
  t.after(() => rm(out, { recursive: true, force: true }))
  async function revision(env) {
    await build(out, env)
    const worker = await readFile(join(out, 'service-worker.js'), 'utf8')
    return worker.match(/kinda-app-shell-v17-[0-9a-f]{16}/)[0]
  }
  const initial = await revision('production')
  assert.notEqual(await revision('preview'), initial)
  assert.equal(await revision('production'), initial)
  const sizes = await Promise.all(['index.html','app.mjs','app.css'].map(async name =>
    gzipSync(await readFile(join(out, name))).length))
  assert.ok(sizes.reduce((a,b) => a + b, 0) < 40000)
  const config = JSON.parse(await readFile(new URL('../vercel.json', import.meta.url)))
  assert.ok(config.buildCommand.startsWith('node --test &&'))
  assert.deepEqual(config.crons, [{ path: '/api/retention', schedule: '0 9 * * *' }])
})
