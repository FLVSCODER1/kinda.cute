import test from 'node:test'
import assert from 'node:assert/strict'
import { privacyHandler } from '../api/privacy.mjs'

function fixture() {
  const rows = new Map()
  const audit = []
  const ref = path => ({ path, set: data => rows.set(path, data), collection: group => collection(path + '/' + group) })
  const snapshot = path => ({ id: path.split('/').pop(), data: () => rows.get(path) })
  const collection = name => ({
    doc: (key = 'auto') => ref(name + '/' + key),
    add: entry => audit.push(entry),
    where: (key, operator, values) => ({ limit: n => ({ get: () => ({
      docs: [...rows.keys()].filter(path => path.startsWith(name + '/') &&
        values.includes(rows.get(path)[key])).slice(0, n).map(snapshot),
    }) }) }),
  })
  const getAll = (...refs) => refs.map(r => snapshot(r.path))
  const db = { collection, getAll, runTransaction: work => work({
    getAll, get: r => snapshot(r.path), delete: r => rows.delete(r.path),
    set: (r, row) => rows.set(r.path, row),
    update: (r, fields) => rows.set(r.path, { ...rows.get(r.path), ...fields }),
  }) }
  async function call(uid, body, headers = {}, allowed = true) {
    const verificationReviewer = ['staff','basic','revoked'].includes(uid)
    const email = uid + (verificationReviewer ? '@example.invalid' : '@student.allenisd.org')
    const auth = {
      verifyIdToken: async () => ({ uid, email, email_verified: true, verificationReviewer,
        safetyReviewer: uid !== 'basic' }),
      getUser: async () => ({ email, emailVerified: true,
        customClaims: { verificationReviewer, safetyReviewer: uid === 'staff' } }),
    }
    const handler = privacyHandler(() => ({ db, auth, store: { consumeRateLimit: () => allowed } }))
    const res = { setHeader(k,v) { this[k] = v }, status(code) { this.code = code; return this },
      json(data) { this.data = data } }
    await handler({ body, method: body ? 'POST' : 'GET', headers: {
      authorization: 'Bearer ' + 't'.repeat(24), 'content-type': 'application/json', ...headers,
    } }, res)
    assert.match(res['Cache-Control'], /no-store/)
    return res
  }
  return { call, rows, audit }
}

test('only the owner and authorized safety staff can read requests', async () => {
  const { call, audit } = fixture()
  for (const kind of ['privacy','appeal','support','safety','deletion']) {
    assert.equal((await call('student', { kind })).data.status, 'open')
  }
  assert.equal((await call('student')).data.requests.length, 5)
  assert.deepEqual((await call('other')).data.requests, [])
  for (const actor of ['basic','revoked']) assert.equal((await call(actor)).code, 403)
  assert.equal((await call('staff')).data.requests[0].kind, 'safety')
  assert.equal(audit[0].action, 'privacy-list')
})
test('stale moderator updates fail and duplicate requests preserve escalation', async () => {
  const { call } = fixture()
  await call('student', { kind: 'appeal' })
  const [item] = (await call('staff')).data.requests
  const input = { id: item.id, version: item.version, action: 'escalated' }
  assert.equal((await call('student', input)).code, 400)
  assert.equal((await call('staff', input)).code, 200)
  assert.equal((await call('student', { kind: 'appeal' })).data.status, 'escalated')
  input.action = 'reviewed'
  assert.equal((await call('staff', input)).code, 409)
  input.version = (await call('staff')).data.requests[0].version
  assert.equal((await call('staff', input)).code, 200)
  assert.equal((await call('student')).data.requests[0].state, 'reviewed')
  assert.deepEqual((await call('staff')).data.requests, [])
})
test('withdrawal removes pending evidence and challenge only for current user', async () => {
  const { call, rows } = fixture()
  rows.set('identityVerificationChallenges/student', {})
  rows.set('profiles/student', {})
  rows.set('enrollmentReviews/other', { status: 'pending' })
  for (const [group, parts] of [['enrollmentReviews','enrollmentReviewEvidence'],
    ['identityVerificationRequests','identityVerificationRequests']]) {
    rows.set(group + '/student', { status: 'pending' })
    for (let i = 0; i < 3; i++) rows.set(group + '/student/' + parts + '/' + i, {})
  }
  assert.equal((await call('student', { action: 'withdraw' })).data.withdrawn, 2)
  assert.deepEqual([...rows.keys()], ['profiles/student','enrollmentReviews/other'])
  rows.set('identityVerificationRequests/student', { status: 'approved' })
  assert.equal((await call('student', { action: 'withdraw' })).data.withdrawn, 0)
  assert.equal(rows.get('identityVerificationRequests/student').status, 'approved')
})
test('deny cross-site, unauthenticated, throttled and over-specified requests', async () => {
  const { call } = fixture()
  assert.equal((await call('s', null, { origin: 'https://external.test' })).code, 403)
  assert.equal((await call('s', null, { authorization: '' })).code, 401)
  assert.equal((await call('s', null, {}, false)).code, 429)
  assert.equal((await call('s', { action: 'withdraw', uid: 'other' })).code, 400)
  assert.equal((await call('s', { kind: 'support', note: 'private' })).code, 400)
})

import { erase } from '../scripts/erase-account.mjs'

test('account erasure requires the matching request, defaults to dry run and revokes before deletion', async () => {
  const version = 'a'.repeat(36)
  const row = { owner: 'sample', kind: 'deletion', version, state: 'open' }
  const log = []
  const collection = name => ({ doc: id => ({
    name: name + '/' + id, collection: child => collection(name + '/' + id + '/' + child),
    get: () => ({ data: () => name === 'privacyCases' ? row : undefined }),
    delete: () => log.push('remove request'),
  }) })
  const db = { collection,
    runTransaction: work => work({ get: ref => ref.get(), update: (_, data) => Object.assign(row, data) }),
    batch: () => ({ delete: ref => log.push(ref.name), commit: () => log.push('commit') }),
  }
  const auth = { getUser: () => ({ emailVerified: true, email: 'sample@student.allenisd.org' }),
    updateUser: () => log.push('disable'), revokeRefreshTokens: () => log.push('revoke'),
    deleteUser: () => log.push('delete user') }
  await erase({ db, auth }, 'sample', version)
  await assert.rejects(erase({ db, auth }, 'sample', 'b'.repeat(36), true))
  await assert.rejects(erase({ db, auth }, 'another', version, true))
  assert.deepEqual(log, [])
  await erase({ db, auth }, 'sample', version, true)
  assert.deepEqual(log.slice(0,2), ['disable','revoke'])
  assert.ok(log.includes('enrollmentReviews/sample/enrollmentReviewEvidence/2'))
  assert.deepEqual(log.slice(-3), ['commit','delete user','remove request'])
})

test('notification preferences are validated and scoped to the signed-in owner', async () => {
  const { call } = fixture()
  const { preferences } = (await call('s')).data
  assert.deepEqual(preferences.quietHours, { start: 1320, end: 420 })
  preferences.muteAll = true
  assert.equal((await call('s', { preferences })).code, 200)
  assert.equal((await call('s')).data.preferences.muteAll, true)
  assert.equal((await call('other')).data.preferences.muteAll, false)
  preferences.quietHours.start = -1
  assert.equal((await call('s', { preferences })).code, 400)
})

test('emergency pause blocks account and evidence handlers before service access', async t => {
  const previous = process.env.KINDA_EMERGENCY_PAUSE
  t.after(() => {
    if (previous === undefined) delete process.env.KINDA_EMERGENCY_PAUSE
    else process.env.KINDA_EMERGENCY_PAUSE = previous
  })
  process.env.KINDA_EMERGENCY_PAUSE = '1'
  for (const route of ['account','session','profile','privacy','verification','verification-challenge',
    'verification-review','daily-seven','enrollment']) {
    const { default: handler } = await import('../api/' + route + '.mjs')
    const res = { setHeader(k,v) { this[k] = v }, status(code) { this.code = code; return this },
      json(body) { this.data = body } }
    await handler({}, res)
    assert.equal(res.code, 503)
    assert.equal(res.data.status, 'paused')
    assert.match(res['Cache-Control'], /no-store/)
  }
})
