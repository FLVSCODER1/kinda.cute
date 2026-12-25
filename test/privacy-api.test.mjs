import test from 'node:test'
import assert from 'node:assert/strict'
import { privacyHandler } from '../api/privacy.mjs'

function fixture({ age = 0, failDelete = false } = {}) {
  const actions = []
  const rows = new Map()
  const audit = []
  const ref = path => ({ path, id: path.split('/').pop(), get: async () => snapshot(path), set: data => rows.set(path, data), collection: group => collection(path + '/' + group) })
  const snapshot = path => ({ ref: ref(path), exists: rows.has(path), id: path.split('/').pop(), data: () => rows.get(path) })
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
            path.split('/').pop() > after && (operator === '==' ? values === rows.get(path)[key] : values.includes(rows.get(path)[key]))).slice(0, n).map(snapshot),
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
    const verificationReviewer = ['staff','secondStaff','basic','revoked'].includes(uid)
    const email = uid + (verificationReviewer ? '@example.invalid' : '@student.allenisd.org')
    const auth = {
      updateUser: async (owner, fields) => actions.push(['disable', owner, fields.disabled]),
      revokeRefreshTokens: async owner => actions.push(['revoke', owner]),
      deleteUser: async owner => {
        if (failDelete) throw new Error('simulated outage')
        actions.push(['delete', owner])
      },
      verifyIdToken: async () => ({ uid, email, email_verified: true, verificationReviewer: verificationReviewer && uid !== 'basic',
        auth_time: Math.floor(Date.now() / 1000) - age }),
      getUser: async () => ({ email, emailVerified: true,
        customClaims: { verificationReviewer: verificationReviewer && uid !== 'revoked' } }),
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
  return { call, rows, audit, actions, db }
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
    'verification-review','_handlers/daily-seven','enrollment']) {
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
  for (const topic of ['Harassment', 'Impersonation']) {
    await call('student', { kind: 'safety', topic })
    const first = (await call('staff')).data.requests[0]
    assert.equal(first.topic, topic)
    assert.equal(first.dangerReported, true)
    assert.equal(first.state, 'escalated')
  }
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

test('assignments are exclusive, expire, and leave an owner-safe case history', async () => {
  const { rows, call } = fixture()
  await call('student', { kind: 'support', topic: 'Technical issue' })
  const item = async id => (await call(id)).data.requests[0]
  const decide = async (id, action) => {
    const { id: key, version } = await item(id)
    return call(id, { action, id: key, version })
  }
  assert.equal((await decide('staff','claim')).code, 200)
  assert.equal((await item('staff')).assignment, 'mine')
  assert.equal((await item('secondStaff')).assignment, 'busy')
  for (const action of ['claim','reviewed','release','escalated']) {
    assert.equal((await decide('secondStaff',action)).code, 409)
  }
  assert.equal((await decide('staff','release')).code, 200)
  await decide('staff','claim')
  const record = rows.get('privacyCases/student-support')
  record.leaseUntil = Date.now() - 1
  assert.equal((await decide('secondStaff','claim')).code, 200)
  assert.equal((await decide('secondStaff','reviewed')).code, 200)
  const student = await item('student')
  assert.doesNotMatch(JSON.stringify(student), /secondStaff|assignee|leaseUntil|version/)
  assert.deepEqual(student.events.map(event => event.action), ['opened','claim','release','claim','claim','reviewed'])
  const resolved = (await call('staff',{ action: 'resolved' })).data.requests[0]
  assert.equal(resolved.state, 'reviewed')
  rows.get('privacyCases/student-support').updated = Date.now() - 31 * 86400000
  assert.deepEqual((await call('staff',{ action: 'resolved' })).data.requests, [])
})
test('an appeal cannot be claimed or resolved by the reviewer of the original decision', async () => {
  for (const [topic, name] of [['Photo decision','identityVerificationRequests'],['Enrollment decision','enrollmentReviews']]) {
    const { call, rows } = fixture()
    rows.set(name + '/student', { reviewedBy: 'staff' })
    await call('student', { kind: 'appeal', topic })
    const [{ id, version }] = (await call('staff')).data.requests
    for (const action of ['claim','reviewed']) {
      assert.equal((await call('staff', { action, id, version })).code, 409)
    }
    assert.equal((await call('secondStaff', { action: 'reviewed', id, version })).code, 200)
  }
})
test('a pause protects only the owner and cannot be started or removed with stale credentials', async () => {
  const { call } = fixture()
  const until = (await call('student',{ action: 'pause-changes' })).data.pausedUntil
  assert.ok(until > Date.now())
  assert.equal((await call('student')).data.pausedUntil, until)
  assert.equal((await call('other')).data.pausedUntil, null)
  assert.equal((await call('student',{ kind: 'appeal' })).code, 200)
  assert.equal((await call('student',{ action: 'withdraw' })).code, 200)
  assert.equal((await call('student',{ action: 'resume-changes' })).data.pausedUntil, null)
  for (const action of ['pause-changes','resume-changes']) {
    assert.equal((await fixture({age: 400}).call('student',{ action })).code,403)
    assert.equal((await call('student',{ action, uid: 'other' })).code,400)
  }
})

test('only safety staff see sanitized retention status and stale job warnings', async () => {
  const { call, rows, audit } = fixture()
  rows.set('accountClosures/private-owner', { state: 'erasing', started: Date.now() - 920000 })
  rows.set('accountClosures/recent', { state: 'erasing', started: Date.now() })
  const notice = (await call('staff', { action: 'maintenance' })).data
  assert.deepEqual(notice.closures, { stalled: 1, capped: false })
  assert.equal(JSON.stringify(notice).includes('private-owner'), false)
  rows.set('maintenance/retention', { state: 'running', started: Date.now() - 310000, run: 'private' })
  for (const id of ['student', 'basic', 'revoked']) {
    assert.notEqual((await call(id, { action: 'maintenance' })).code, 200)
  }
  const { data } = await call('staff',{ action: 'maintenance' })
  assert.equal(data.stale,true)
  assert.equal(data.run,undefined)
  assert.equal(audit.at(-1).action,'maintenance-read')
})

import { registerSession, bindSessionStore } from '../server/session-ledger.mjs'
import { recoverClosures } from '../server/closure-recovery.mjs'
import { ensureChangesAllowed } from '../server/privacy-controls.mjs'

test('session revocation survives replay, is owner scoped and never stores bearer credentials', async () => {
  const { db, rows, call } = fixture()
  const auth = {}
  bindSessionStore(auth, db)
  const claims = { uid: 'student', exp: Math.floor(Date.now()/1000) + 3600 }
  const id = await registerSession(auth, claims, 'private bearer token')
  assert.equal(JSON.stringify(rows.get('appSessions/student')).includes('private bearer token'), false)
  assert.equal((await call('student')).data.sessions[0].id, id)
  const end = { action: 'end-session', session: id }
  assert.equal((await call('other', end)).code, 409)
  assert.equal((await call('student', end)).code, 200)
  assert.equal(await registerSession(auth, claims, 'private bearer token'), false)
  assert.deepEqual((await call('student')).data.sessions, [])
})
test('notice history is idempotent, exported and scoped to the owner', async () => {
  const { call } = fixture()
  const request = { action: 'acknowledge', version: '1' }
  assert.equal((await call('student', { ...request, version: '2' })).code, 400)
  const saved = (await call('student', request)).data.history
  assert.equal(saved.length, 1)
  assert.deepEqual((await call('student', request)).data.history, saved)
  assert.deepEqual((await call('student', { action: 'export' })).data.account.acknowledgments, saved)
  assert.deepEqual((await call('other')).data.history, [])
})
test('staff protection requires explicit request, reservation and independent appeal reviewer', async () => {
  const { call, db } = fixture()
  async function act(who, action, kind = 'support') {
    const { id, version } = (await call(who)).data.requests.find(row => row.kind === kind)
    return (await call(who, { id, version, action })).code
  }
  await call('student', { kind: 'support', topic: 'Technical issue' })
  assert.equal(await act('staff','claim'), 200)
  assert.equal(await act('staff','suspend'), 409)
  await call('student', { kind: 'support', topic: 'Suspend changes for account recovery' })
  assert.equal(await act('staff','suspend'), 409)
  assert.equal(await act('staff','claim'), 200)
  assert.equal(await act('staff','suspend'), 200)
  const check = () => db.runTransaction(tx => ensureChangesAllowed(tx, db, 'student', Date.now()))
  await assert.rejects(check(), /paused/)
  await call('student', { kind: 'appeal', topic: 'Account restriction' })
  assert.equal(await act('staff','claim','appeal'), 409)
  assert.equal(await act('secondStaff','claim','appeal'), 200)
  assert.equal(await act('secondStaff','reinstate','appeal'), 200)
  await check()
  const support = (await call('student')).data.requests.find(row => row.kind === 'support')
  assert.match(support.reply, /lifted/)
  assert.equal(await act('staff','claim'), 200)
  assert.equal(await act('staff','suspend'), 409)
})
test('recovery rejects identity and case drift, retries a disabled confirmed account once', async () => {
  const { db, rows } = fixture()
  const now = Date.now()
  const createdAt = new Date(now - 86400000).toUTCString()
  const lock = { retry: true, state: 'erasing', started: now - 1000000, createdAt, id: 'fixture' }
  rows.set('accountClosures/student', lock)
  rows.set('profiles/student', { displayName: 'Sample' })
  const user = { email: 'sample@student.allenisd.org', metadata: { creationTime: createdAt }, disabled: true }
  let deleted = 0
  const auth = { getUser: () => user, revokeRefreshTokens() {}, deleteUser() { deleted++ } }
  assert.equal((await recoverClosures(db, auth, now)).blocked, 1)
  rows.set('privacyCases/student-deletion', { owner: 'student', state: 'erasing', kind: 'deletion', version: lock.id })
  user.disabled = false
  assert.equal((await recoverClosures(db, auth, now)).blocked, 1)
  user.disabled = true
  rows.set('privacyCases/student-safety', { state: 'open' })
  assert.equal((await recoverClosures(db, auth, now)).blocked, 1)
  assert.ok(rows.has('profiles/student'))
  rows.delete('privacyCases/student-safety')
  assert.equal((await recoverClosures(db, auth, now)).completed, 1)
  assert.equal(rows.has('profiles/student'), false)
  assert.equal((await recoverClosures(db, auth, now)).completed, 0)
  assert.equal(deleted, 1)
})

import { createAccountService } from '../server/account-service.mjs'
import { currentFirebaseIdentity } from '../server/firebase-identity.mjs'
import { createDailySevenHandler } from '../api/_handlers/daily-seven.mjs'

test('revoked app tokens cannot read profiles, identity or availability through separate verifiers', async () => {
  const { db, call } = fixture()
  const token = 'synthetic-session-token-001'
  const email = 'sample@student.allenisd.org'
  const claims = { uid: 'student', email, email_verified: true, exp: Math.floor(Date.now()/1000) + 3600 }
  const auth = { verifyIdToken: () => claims, getUser: () => ({ email, emailVerified: true }) }
  bindSessionStore(auth, db)
  const { session } = await currentFirebaseIdentity(auth, token)
  assert.equal((await call('student', { action: 'end-session', session })).code, 200)
  await assert.rejects(currentFirebaseIdentity(auth, token), /Sign in again/)
  await assert.rejects(createAccountService({ auth, store: {} }).getProfile(token), /Sign in again/)
  const handler = createDailySevenHandler({ getService: () => ({ auth }) })
  const res = { setHeader() {}, status(code) { this.code = code; return this }, json() {} }
  await handler({ method: 'GET', headers: { authorization: 'Bearer ' + token } }, res)
  assert.equal(res.code, 401)
})

test('denied staff restrictions leave an audit event without exposing a subject', async () => {
  const { call, audit } = fixture({ age: 301 })
  await call('student', { kind: 'support', topic: 'Suspend changes for account recovery' })
  const [{ id, version }] = (await call('staff')).data.requests
  assert.equal((await call('staff', { id, version, action: 'suspend' })).code, 403)
  assert.equal(audit.at(-1).action, 'restriction-denied')
  assert.equal(audit.at(-1).id, null)
  assert.equal((await call('student')).data.restrictedUntil, null)
})

test('global sign-out clears old entries and stops late registration even after a fresh login', async () => {
  const { call, db, rows } = fixture()
  const auth = {}
  bindSessionStore(auth, db)
  const tick = Math.floor(Date.now()/1000)
  const claims = { uid: 'student', auth_time: tick, exp: tick + 3600 }
  await registerSession(auth, claims, 'first')
  await registerSession(auth, claims, 'second')
  await registerSession(auth, { ...claims, uid: 'other' }, 'other')
  assert.equal((await call('student')).data.sessions.length, 2)
  assert.equal((await call('student', { action: 'signout-all' })).data.status, 'revoked')
  assert.deepEqual((await call('student')).data.sessions, [])
  const cutoff = rows.get('appSessions/student').revokedThrough
  assert.equal(await registerSession(auth, claims, 'first'), false)
  const fresh = await registerSession(auth, { ...claims, auth_time: cutoff + 1 }, 'new', (cutoff + 1)*1000)
  assert.ok(fresh)
  assert.equal(await registerSession(auth, { ...claims, auth_time: cutoff }, 'late'), false)
  assert.equal((await call('student')).data.sessions[0].id, fresh)
  assert.equal((await call('other')).data.sessions.length, 1)
})

test('audit downloads require current safety access and record only an authorization event', async () => {
  const { call, audit } = fixture()
  const request = { action: 'authorize-export' }
  for (const uid of ['student', 'revoked', 'basic']) assert.notEqual((await call(uid, request)).code, 200)
  assert.equal((await call('staff', { ...request, subject: 'student' })).code, 400)
  assert.deepEqual((await call('staff', request)).data, { status: 'authorized' })
  assert.equal(audit.length, 1)
  assert.equal(audit[0].action, 'history-export-authorized')
  assert.equal(audit[0].id, null)
})

test('verification staff can open all four staff views with current credentials only', async () => {
  const { call } = fixture()
  for (const body of [null, { action: 'resolved' }, { action: 'history' }, { action: 'maintenance' }]) {
    assert.equal((await call('staff', body)).code, 200)
    for (const id of ['basic', 'revoked']) assert.equal((await call(id, body)).code, 403)
  }
})
