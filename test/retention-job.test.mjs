import assert from 'node:assert/strict'
import test from 'node:test'
import { retentionHandler } from '../api/retention.mjs'

const secret = 'local-test-credential'.repeat(2)
const env = {
  VERCEL_ENV: 'production', VERCEL_GIT_COMMIT_REF: 'main', CRON_SECRET: secret,
  RETENTION_MODE: 'dry-run', FIREBASE_PROJECT_ID: 'demo-only',
}
const headers = { authorization: 'Bearer ' + secret }
function fixture() {
  let status, hits = 0
  const db = {
    collection(name) {
      assert.equal(name, 'maintenance')
      return { doc: key => key }
    },
    async runTransaction(work) {
      return work({
        get: ref => ({ data: () => status }),
        set: (ref, fields) => { status = fields },
        update: (ref, fields) => Object.assign(status, fields),
      })
    },
  }
  async function invoke(overrides = {}, request = {}, cleanup = async () => ({})) {
    const res = {
      setHeader(k,v) { this[k] = v },
      status(code) { this.code = code; return this },
      json(body) { this.data = body },
    }
    await retentionHandler({ env: { ...env, ...overrides }, cleanup, database: async () => {
      hits++
      return db
    } })({ method: 'GET', headers, ...request }, res)
    assert.match(res['Cache-Control'], /no-store/)
    return res
  }
  return { invoke, status: () => status, hits: () => hits }
}

test('cleanup requires explicit mode, production main, private auth and matching apply project', async () => {
  const { invoke, hits } = fixture()
  for (const override of [
    { VERCEL_ENV: 'preview' }, { VERCEL_GIT_COMMIT_REF: 'other' }, { KINDA_EMERGENCY_PAUSE: '1' },
    { RETENTION_MODE: undefined }, { CRON_SECRET: 'short' }, { RETENTION_MODE: 'apply' },
    { RETENTION_MODE: 'apply', CONFIRM_RETENTION_PROJECT: 'wrong' },
  ]) assert.ok((await invoke(override)).code >= 400)
  for (const request of [
    { headers: {} }, { headers: { authorization: 'Bearer ' + 'x'.repeat(secret.length) } },
    { headers: { ...headers, origin: 'https://example.invalid' } }, { method: 'POST' }, { url: '/?dry=0' },
  ]) assert.ok((await invoke({}, request)).code >= 400)
  assert.equal(hits(), 0)
})
test('cleanup reports counts only, protects overlapping runs and records partial failures', async () => {
  const { invoke, status } = fixture()
  const dry = await invoke({}, {}, async (_, options) => {
    assert.equal(options.apply, false)
    assert.equal((await invoke()).code, 409)
    return { confidential: { count: 4, fullBatch: true }, another: { count: 5 } }
  })
  assert.equal(dry.code, 200)
  assert.equal(status().records, 9)
  assert.equal(status().fullBatch, true)
  assert.ok(!JSON.stringify(status()).includes('confidential'))
  assert.deepEqual(dry.data, { status: 'complete' })
  const apply = { RETENTION_MODE: 'apply', CONFIRM_RETENTION_PROJECT: 'demo-only' }
  const failed = await invoke(apply, {}, async (_, options) => {
    assert.equal(options.apply, true)
    throw Error('confidential')
  })
  assert.equal(failed.code, 503)
  assert.equal(status().state, 'incomplete')
  assert.equal(status().records, undefined)
  assert.equal((await invoke(apply)).code, 200)
})

test('automatic closure retries require apply and a separate opt-in', async () => {
  const { invoke } = fixture()
  assert.equal((await invoke({ RETRY_CONFIRMED_CLOSURES: '1' })).code, 200)
  assert.equal((await invoke({ RETENTION_MODE: 'apply', CONFIRM_RETENTION_PROJECT: 'demo-only' })).code, 200)
})
