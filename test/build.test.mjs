import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build } from '../scripts/build.mjs'

test('only a preview build includes the simulator, even after rebuilding in place', async t => {
  const out = await mkdtemp(join(tmpdir(), 'kinda-test-'))
  t.after(() => rm(out, { recursive: true, force: true }))
  const page = () => readFile(join(out, 'index.html'), 'utf8')
  for (const environment of ['production', undefined, 'development', 'Preview']) {
    await build(out, 'preview')
    assert.deepEqual((await readdir(out)).sort(), ['enrollment.mjs', 'index.html', 'lab.mjs'])
    assert.match(await page(), /lab\.mjs/)
    await build(out, environment)
    assert.deepEqual(await readdir(out), ['index.html'])
    assert.equal(await page(), await readFile(new URL('../public/index.html', import.meta.url), 'utf8'))
    assert.doesNotMatch(await page(), /<(script|form|input)\b/i)
  }
})
