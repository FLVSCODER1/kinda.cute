import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import handler from '../api/profile.mjs'

async function request({ method = 'GET', headers = {} } = {}) {
  const res = {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(name, value) {
      this.headers[name] = value
    },
    status(code) {
      this.statusCode = code
      return this
    },
    json(body) {
      this.body = body
      return this
    },
  }
  await handler({ method, headers, body: undefined }, res)
  return res
}

test('account API is closed by default and does not initialize Firebase', async t => {
  const original = process.env.KINDA_BACKEND_ENABLED
  t.after(() => {
    if (original === undefined) delete process.env.KINDA_BACKEND_ENABLED
    else process.env.KINDA_BACKEND_ENABLED = original
  })
  delete process.env.KINDA_BACKEND_ENABLED

  const response = await request()
  assert.equal(response.statusCode, 503)
  assert.equal(response.body.error, 'Account services are not open.')
  assert.equal(response.headers['Cache-Control'], 'no-store')
  assert.equal(response.headers['Cross-Origin-Resource-Policy'], 'same-origin')
})

test('account API rejects unsupported methods and cross-site calls', async () => {
  const method = await request({ method: 'POST' })
  assert.equal(method.statusCode, 405)
  assert.equal(method.headers.Allow, 'GET, PUT')

  const origin = await request({
    method: 'PUT',
    headers: {
      origin: 'https://attacker.example',
      host: 'app.example',
      'sec-fetch-site': 'cross-site',
    },
  })
  assert.equal(origin.statusCode, 403)
})

test('profile writes require JSON and Firestore blocks all direct client access', async t => {
  const original = process.env.KINDA_BACKEND_ENABLED
  t.after(() => {
    if (original === undefined) delete process.env.KINDA_BACKEND_ENABLED
    else process.env.KINDA_BACKEND_ENABLED = original
  })
  process.env.KINDA_BACKEND_ENABLED = 'true'

  const response = await request({
    method: 'PUT',
    headers: {
      authorization: 'Bearer synthetic-token',
      'content-type': 'text/plain',
    },
  })
  assert.equal(response.statusCode, 415)

  const rules = await readFile(new URL('../firestore.rules', import.meta.url), 'utf8')
  assert.match(rules, /match \/\{document=\*\*\}[\s\S]*allow read, write: if false;/)
})
