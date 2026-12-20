import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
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
      assert.equal(source, await readFile(new URL('../public/' + file, import.meta.url), 'utf8'))
      const visible =
        file === 'editor.mjs' ? source.replace("fetch('/api/interest-matches',", 'interestRequest(') : source
      assert.doesNotMatch(
        visible,
        /<form\b|\b(fetch|WebSocket|XMLHttpRequest|sendBeacon|localStorage|sessionStorage)\b|lab\.mjs/i,
      )
    }
    assert.match(await readFile(join(out, 'index.html'), 'utf8'), /src="\/app\.mjs"/)
  }
})
