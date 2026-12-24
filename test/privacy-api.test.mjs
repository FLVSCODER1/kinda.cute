import test from 'node:test'
import assert from 'node:assert/strict'
import { privacyHandler } from '../api/privacy.mjs'

function fixture({ age = 0, failDelete = false } = {}) {
  const actions = []
  const rows = new Map()
  const audit = []
  const ref = path => ({ path, get: async () => snapshot(path), set: data => rows.set(path, data), collection: group => collection(path + '/' + group) })
  const snapshot = path => ({ exists: rows.has(path), id: path.split('/').pop(), data: () => rows.get(path) })
  const collection = name => ({
    doc: (key = 'auto') => ref(name + '/' + key),
    add: entry => audit.push(entry),
    orderBy: () => ({ limit: n => ({ get: () => ({
      docs: audit.slice(-n).reverse().map(row => ({ data: () => row })),
    }) }) }),
    where: (key, operator, values) => {
      let after = ''
      const query = {
        startAfter(cursor) { after = cursor.id; return query },
        limit: n => ({ get: () => ({
          docs: [...rows.keys()].sort().filter(path => path.startsWith(name + '/') &&
            path.split('/').pop() > after && values.includes(rows.get(path)[key])).slice(0, n).map(snapshot),
        }) }),
      }
      return query
    },
  })
  const getAll = (...refs) => refs.map(r => snapshot(r.path))
  const db = { collection, getAll, batch() {
    const writes = []
    return {
      set: (r, row) => writes.push(() => rows.set(r.path, row)),
      delete: r => writes.push(() => rows.delete(r.path)),
      commit: async () => { for (const write of writes) write() },
    }
  }, runTransaction: work => work({
    getAll, get: r => snapshot(r.path), delete: r => rows.delete(r.path),
    set: (r, row) => rows.set(r.path, row),
    update: (r, fields) => rows.set(r.path, { ...rows.get(r.path), ...fields }),
  }) }
  async function call(uid, body, headers = {}, allowed = true) {
    const verificationReviewer = ['staff','basic','revoked'].includes(uid)
    const email = uid + (verificationReviewer ? '@example.invalid' : '@student.allenisd.org')
    const auth = {
      updateUser: async (owner, fields) => actions.push(['disable', owner, fields.disabled]),
      revokeRefreshTokens: async owner => actions.push(['revoke', owner]),
      deleteUser: async owner => {
        if (failDelete) throw new Error('simulated outage')
        actions.push(['delete', owner])
      },
      verifyIdToken: async () => ({ uid, email, email_verified: true, verificationReviewer,
        auth_time: Math.floor(Date.now() / 1000) - age,
        safetyReviewer: uid !== 'basic' }),
      getUser: async () => ({ email, emailVerified: true,
        customClaims: { verificationReviewer, safetyReviewer: uid === 'staff' } }),
    }
    const handler = privacyHandler(() => ({ db, auth, store: { consumeRateLimit: () => allowed,
      getProfile: async owner => rows.get('profiles/' + owner) } }))
    const res = { setHeader(k,v) { this[k] = v }, status(code) { this.code = code; return this },
      json(data) { this.data = data } }
    await handler({ body, method: body ? 'POST' : 'GET', headers: {
      authorization: 'Bearer ' + 't'.repeat(24), 'content-type': 'application/json', ...headers,
    } }, res)
    assert.match(res['Cache-Control'], /no-store/)
    return res
  }
  return { call, rows, audit, actions }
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
    get: () => ({ data: () => name === 'privacyCases' && id.endsWith('-deletion') ? row : undefined }),
    delete: () => log.push('remove request'),
  }) })
  const db = { collection,
    runTransaction: work => work({ get: ref => ref.get(), set() {}, update: (_, data) => Object.assign(row, data) }),
    batch: () => ({ set: ref => log.push(ref.name), delete: ref => log.push(ref.name), commit: () => log.push('commit') }),
  }
  const auth = { getUser: async () => ({ emailVerified: true, email: 'sample@student.allenisd.org' }),
    updateUser: () => log.push('disable'), revokeRefreshTokens: () => log.push('revoke'),
    deleteUser: () => log.push('delete user') }
  await erase({ db, auth }, 'sample', version)
  await assert.rejects(erase({ db, auth }, 'sample', 'b'.repeat(36), true))
  await assert.rejects(erase({ db, auth }, 'another', version, true))
  assert.deepEqual(log, [])
  await erase({ db, auth }, 'sample', version, true)
  assert.deepEqual(log.slice(0,2), ['disable','revoke'])
  assert.ok(log.includes('enrollmentReviews/sample/enrollmentReviewEvidence/2'))
  assert.deepEqual(log.slice(-5), ['commit','delete user','privacyCases/sample-deletion','accountClosures/sample','commit'])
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

const eraseHeaders = { host: 'private.test', origin: 'https://private.test',
  'sec-fetch-site': 'same-origin', 'x-confirm-erasure': 'DELETE' }

test('fresh authentication required for export, revocation and erasure', async () => {
  for (const age of [301,-300]) {
    const { call, actions } = fixture({ age })
    for (const action of ['export','signout-all','erase']) {
      const result = await call('sample', { action }, eraseHeaders)
      assert.equal(result.code, 403)
      assert.equal(result.data.status, 'reauthenticate')
    }
    assert.deepEqual(actions, [])
  }
})
test('download includes only current profile fields and redacted status', async () => {
  const { rows, call, actions } = fixture()
  rows.set('profiles/sample', { displayName: 'A', internal: 'excluded' })
  rows.set('profiles/other', { displayName: 'excluded' })
  rows.set('identityVerificationRequests/sample', { status: 'pending', code: 'excluded', photo: 'excluded' })
  rows.set('enrollmentReviews/sample', { status: 'unconfirmed', reviewedBy: 'excluded' })
  const { data } = await call('sample', { action: 'export' })
  assert.deepEqual(data.account.profile, { displayName: 'A' })
  assert.deepEqual(data.account.reviewStatus, { identity: 'pending', enrollment: 'unconfirmed' })
  assert.doesNotMatch(JSON.stringify(data), /excluded/)
  assert.equal((await call('sample', { action: 'export', uid: 'other' })).code, 400)
  assert.equal((await call('sample', { action: 'signout-all' })).data.status, 'revoked')
  assert.deepEqual(actions, [['revoke','sample']])
})
test('erasure requires explicit same-origin confirmation and does not remove other users', async () => {
  const { rows, call, actions } = fixture()
  rows.set('profiles/sample', { displayName: 'A' })
  rows.set('profiles/other', { displayName: 'B' })
  const body = { action: 'erase' }
  for (const headers of [{}, { ...eraseHeaders, 'x-confirm-erasure': '' }, { ...eraseHeaders, origin: '' }]) {
    assert.equal((await call('sample', body, headers)).code, 403)
  }
  assert.equal((await call('sample', { ...body, uid: 'other' }, eraseHeaders)).code, 400)
  assert.deepEqual(actions, [])
  assert.equal((await call('sample', body, eraseHeaders)).data.status, 'deleted')
  assert.deepEqual(actions, [['disable','sample',true], ['revoke','sample'], ['delete','sample']])
  assert.equal(rows.has('profiles/sample'), false)
  assert.equal(rows.has('profiles/other'), true)
  assert.equal(rows.get('accountClosures/sample').state, 'closed')
  assert.equal((await call('sample', { kind: 'appeal' })).code, 503)
  assert.equal(rows.has('privacyCases/sample-appeal'), false)
})
test('pending safety cases require staff handling and failed closures stay locked', async () => {
  const f = fixture()
  await f.call('sample', { kind: 'safety' })
  assert.equal((await f.call('sample', { action: 'erase' }, eraseHeaders)).data.status, 'manual')
  assert.deepEqual(f.actions, [])
  const failed = fixture({ failDelete: true })
  assert.equal((await failed.call('sample', { action: 'erase' }, eraseHeaders)).data.status, 'pending')
  assert.equal(failed.rows.get('accountClosures/sample').state, 'erasing')
  assert.equal(failed.rows.get('privacyCases/sample-deletion').state, 'erasing')
})

test('staff can only send predefined replies and updates invalidate older decisions', async () => {
  const { call } = fixture()
  assert.equal((await call('student', { kind: 'appeal', topic: 'arbitrary text' })).code, 400)
  await call('student', { kind: 'appeal', topic: 'Photo decision' })
  const [first] = (await call('staff')).data.requests
  assert.equal(first.topic, 'Photo decision')
  const decision = { action: 'reviewed', id: first.id, version: first.version, reply: 'unchanged' }
  assert.equal((await call('staff', { ...decision, reply: 'unrestricted' })).code, 400)
  assert.equal((await call('staff', { ...decision, reply: 'safety' })).code, 409)
  await call('student', { kind: 'appeal', topic: 'Enrollment decision' })
  assert.equal((await call('staff', decision)).code, 409)
  decision.version = (await call('staff')).data.requests[0].version
  assert.equal((await call('staff', decision)).code, 200)
  const [response] = (await call('student')).data.requests
  assert.match(response.reply, /original decision stands/)
  assert.equal(response.topic, 'Enrollment decision')
  assert.equal(response.version, undefined)
  const urgent = await call('student', { kind: 'safety', topic: 'Threat or immediate danger' })
  assert.equal(urgent.data.status, 'escalated')
})
test('audit history is staff-only, excludes subjects, and logs access', async () => {
  const { call, audit } = fixture()
  const at = Date.now()
  audit.push({ actor: 'staff', action: 'photo-read', at, subject: 'private', id: 'private' })
  audit.push({ actor: 'staff', action: 'photo-read', at: at - 91 * 86400000 })
  for (const actor of ['student','basic','revoked']) {
    assert.notEqual((await call(actor, { action: 'history' })).code, 200)
  }
  assert.deepEqual((await call('staff', { action: 'history' })).data.entries, [
    { actor: 'staff', action: 'photo-read', at },
  ])
  assert.equal(audit.at(-1).action, 'history-read')
})
test('queue cursor preserves the next batch across client sorting', async () => {
  const { call, rows } = fixture()
  for (let i = 0; i < 105; i++) {
    rows.set('privacyCases/user' + (1000 + i), { state: 'open', kind: 'support', created: 105 - i })
  }
  const page = (await call('staff')).data
  assert.equal(page.requests.length,100)
  assert.equal(page.next,'user1099')
  const next = (await call('staff', { action: 'page', after: page.next })).data
  assert.equal(next.requests.length,5)
  assert.equal(next.next,null)
  assert.equal((await call('staff', { action: 'page', after: 'invalid/path' })).code,400)
})
