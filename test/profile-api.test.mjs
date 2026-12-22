import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import handler from '../api/profile.mjs'

async function request({ method = 'GET', headers = {}, body } = {}) {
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
  await handler({ method, headers, body }, res)
  return res
}

test('account API has no default closed gate', async () => {
  const response = await request()
  assert.equal(response.statusCode, 401)
  assert.equal(response.headers['Cache-Control'], 'no-store')
  assert.equal(response.headers['Cross-Origin-Resource-Policy'], 'same-origin')
})

test('account API rejects unsupported methods and cross-site calls', async () => {
  const method = await request({ method: 'PATCH' })
  assert.equal(method.statusCode, 405)
  assert.equal(method.headers.Allow, 'GET, POST, PUT')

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

test('profile writes require JSON and Firestore blocks all direct client access', async () => {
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

test('profile writes reject oversized photo requests before Firebase', async () => {
  const response = await request({
    method: 'PUT',
    headers: {
      authorization: 'Bearer synthetic-token',
      'content-type': 'application/json',
      'content-length': String(768 * 1024 + 1),
    },
    body: {},
  })
  assert.equal(response.statusCode, 413)

  const actual = await request({
    method: 'PUT',
    headers: {
      authorization: 'Bearer synthetic-token',
      'content-type': 'application/json',
    },
    body: { photo: 'x'.repeat(768 * 1024) },
  })
  assert.equal(actual.statusCode, 413)
})
