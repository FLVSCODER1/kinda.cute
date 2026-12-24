import { test } from 'node:test'
import assert from 'node:assert/strict'
import { gateway } from '../api/review.mjs'

async function run(queue, input, upstream, env = 'production', overrides = {}) {
  const headers = { host: 'mod.test', origin: 'https://mod.test', 'sec-fetch-site': 'same-origin',
    'content-type': 'application/json', authorization: 'Bearer test', ...overrides }
  const res = { setHeader(k,v) { this[k] = v }, status(code) { this.code = code; return this },
    json(data) { this.data = data }, send(data) { this.data = data } }
  await gateway(env, upstream)({ headers, method: 'POST', body: { queue, input } }, res)
  assert.match(res['Cache-Control'], /no-store/)
  return res
}

test('nonproduction, cross-site and unsupported requests never reach the backend', async () => {
  let calls = 0
  const spy = () => calls++
  assert.equal((await run('photo', null, spy, 'preview')).code, 404)
  assert.equal((await run('photo', null, spy, 'production', { origin: 'https://other.test' })).code, 403)
  assert.equal((await run('school', { action: 'request' }, spy)).code, 400)
  assert.equal((await run('profile', null, spy)).code, 400)
  assert.equal((await run('photo', null, spy, 'production', { authorization: '' })).code, 401)
  assert.equal(calls, 0)
})

test('only reviewer logins return a token', async () => {
  const login = role => run('login', { email: 'mock', password: 'mock' },
    () => Response.json({ role, idToken: 'test' }))
  const student = await login('student')
  assert.equal(student.code, 403)
  assert.equal(student.data.idToken, undefined)
  assert.deepEqual((await login('reviewer')).data, { idToken: 'test' })
})

test('photo and school queues use the existing reviewer authorization', async () => {
  const response = await run('photo', null, (url, options) => {
    assert.equal(url, 'https://kindawantu.vercel.app/api/verification-review')
    assert.equal(options.headers.Authorization, 'Bearer test')
    assert.equal(options.method, 'GET')
    return Response.json({ requests: [] })
  })
  assert.deepEqual(response.data.requests, [])
  const school = await run('school', null, (url, options) => {
    assert.equal(url, 'https://kindawantu.vercel.app/api/enrollment')
    assert.equal(options.headers.Authorization, 'Bearer test')
    assert.equal(options.method, 'GET')
    return Response.json({ requests: [] })
  })
  assert.deepEqual(school.data.requests, [])
})

test('branch builds never enable the production reviewer gateway', async () => {
  const { default: handler } = await import('../api/review.mjs')
  if (process.env.VERCEL_GIT_COMMIT_REF === 'main' && process.env.VERCEL_ENV === 'production') return
  const res = { setHeader() {}, status(code) { this.code = code; return this }, json() {} }
  await handler({}, res)
  assert.equal(res.code, 404)
})

test('safety queue forwards staff statuses only', async () => {
  for (const action of ['withdraw','approve','request']) {
    assert.equal((await run('privacy', { action }, () => assert.fail())).code, 400)
  }
  const result = await run('privacy', null, (url, options) => {
    assert.match(url, /\/api\/privacy$/)
    assert.equal(options.method, 'GET')
    return Response.json({ requests: [] })
  })
  assert.equal(result.code, 200)
})

test('moderator gateway keeps student account controls outside the staff routes', async () => {
  for (const action of ['export','erase','signout-all']) {
    assert.equal((await run('privacy', { action }, () => assert.fail())).code, 400)
  }
  const history = await run('privacy', { action: 'history' }, (url, options) => {
    assert.equal(options.method, 'POST')
    assert.deepEqual(JSON.parse(options.body), { action: 'history' })
    return Response.json({ entries: [] })
  })
  assert.deepEqual(history.data, { entries: [] })
})

test('audit export permission is checked upstream and a revoked role fails closed', async () => {
  const result = await run('privacy', { action: 'authorize-export' }, (url, options) => {
    assert.equal(options.headers.Authorization, 'Bearer test')
    assert.equal(options.method, 'POST')
    assert.deepEqual(JSON.parse(options.body), { action: 'authorize-export' })
    return new Response(null, { status: 403 })
  })
  assert.equal(result.code, 403)
})
