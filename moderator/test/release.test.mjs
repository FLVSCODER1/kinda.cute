import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { symlink } from 'node:fs/promises'

test('rebuilding a moderator rollback replaces the preview client and keeps no-store headers', async t => {
  const root = fileURLToPath(new URL('../', import.meta.url))
  const cwd = await mkdtemp(join(tmpdir(), 'mod-release-'))
  t.after(() => rm(cwd, { recursive: true, force: true }))
  for (const name of ['public','live.mjs','sample.mjs']) await symlink(join(root, name), join(cwd, name))
  for (const [env, ref, expected] of [['production','main','live'],['production','feature','sample'],
    ['preview','main','sample'],['production','main','live']]) {
    execFileSync(process.execPath, [join(root,'build.mjs')], { cwd,
      env: { VERCEL_ENV: env, VERCEL_GIT_COMMIT_REF: ref } })
    assert.deepEqual(await readFile(join(cwd, 'dist/client.mjs')), await readFile(join(root, expected + '.mjs')))
  }
  const config = JSON.parse(await readFile(join(root,'vercel.json')))
  assert.match(config.buildCommand, /^node --test &&/)
  assert.ok(config.headers[0].headers.some(h => h.key === 'Cache-Control' && h.value.includes('no-store')))
})
