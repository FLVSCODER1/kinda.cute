import test from 'node:test'
import assert from 'node:assert/strict'
import handler from '../api/account.mjs'

async function request({ method = 'POST', headers = {}, body } = {}) {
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
    json(value) {
      this.body = value
    },
  }
  await handler({ method, headers, body }, res)
  return res
}

test('account creation rejects unsupported methods and cross-site requests', async () => {
  const method = await request({ method: 'GET' })
  assert.equal(method.statusCode, 405)

  const origin = await request({
    headers: {
      origin: 'https://attacker.example',
      host: 'app.example',
      'sec-fetch-site': 'cross-site',
    },
  })
  assert.equal(origin.statusCode, 403)
})

test('account creation validates JSON, student domain, and password', async () => {
  for (const body of [
    { email: 'student@gmail.com', password: 'long-password' },
    { email: 'student@student.allenisd.org', password: 'short' },
  ]) {
    const response = await request({
      headers: { 'content-type': 'application/json' },
      body,
    })
    assert.equal(response.statusCode, 400)
  }

  const wrongType = await request({ headers: { 'content-type': 'text/plain' }, body: {} })
  assert.equal(wrongType.statusCode, 415)
})
