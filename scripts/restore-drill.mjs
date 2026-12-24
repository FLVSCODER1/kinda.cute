// Synthetic only. Both emulator instances and the snapshot are disposable.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rm, access } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createServer } from 'node:net'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { Firestore } from 'firebase-admin/firestore'
import { removePrimaryRecords, finishClosure } from '../server/privacy-controls.mjs'
import { createAccountStore } from '../server/firebase-admin.mjs'

const projectId = 'demo-kinda-recovery'
const jar = process.env.FIRESTORE_EMULATOR_JAR
assert.ok(jar, 'Set FIRESTORE_EMULATOR_JAR to a trusted local emulator JAR.')
await access(jar)
const folder = await mkdtemp(join(tmpdir(), 'kinda-local-restore-'))
const instances = []
const clients = []
async function launch(seed) {
  const listener = createServer()
  listener.listen(0, '127.0.0.1')
  await once(listener, 'listening')
  const port = listener.address().port
  await new Promise(resolve => listener.close(resolve))
  const host = '127.0.0.1:' + port
  const service = spawn('java', ['-XX:ActiveProcessorCount=2','-jar',resolve(jar),
    '--host','127.0.0.1','--port', String(port),'--project_id',projectId,
    '--rules',resolve('firestore.rules'),...(seed ? ['--seed_from_export',seed] : [])],
    { cwd: folder, stdio: ['ignore','pipe','pipe'] })
  let logs = ''
  for (const stream of [service.stdout, service.stderr]) stream.on('data', data => { logs = (logs + data).slice(-4000) })
  instances.push(service)
  for (let i = 0; i < 180; i++) {
    if (service.exitCode !== null) throw Error('Local emulator exited. ' + logs)
    if (logs.includes('Dev App Server is now running')) {
      process.env.FIRESTORE_EMULATOR_HOST = host
      const db = new Firestore({ projectId, host, ssl: false })
      clients.push(db)
      // Establish the client before the next emulator starts.
      await db.doc('drill/ready').get()
      return { db, host }
    }
    await delay(250)
  }
  throw Error('Local emulator startup failed. ' + logs)
}

try {
  const source = await launch()
  const db = source.db
  const kept = 'profiles/sample-preserved'
  const removed = 'profiles/sample-deleted'
  const part = 'enrollmentReviews/sample-deleted/enrollmentReviewEvidence/0'
  const lock = 'accountClosures/sample-deleted'
  await db.doc(kept).set({ displayName: 'Fixture' })
  await db.doc(removed).set({ displayName: 'Erase fixture' })
  await db.doc(part).set({ segment: 'fictional evidence' })
  const response = await fetch('http://' + source.host + '/emulator/v1/projects/' + projectId + ':export', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ database: 'projects/' + projectId + '/databases/(default)',
      export_directory: folder, export_name: 'snapshot' }),
  })
  assert.ok(response.ok, await response.text())
  const metadata = join(folder,'snapshot','snapshot.overall_export_metadata')
  await access(metadata)
  await removePrimaryRecords(db,'sample-deleted')
  await finishClosure(db,'sample-deleted','sample-operation',Date.now())
  const ledger = (await db.doc(lock).get()).data()
  assert.equal(ledger.state, 'closed')
  assert.equal((await db.doc(removed).get()).exists, false)

  const restored = (await launch(metadata)).db
  assert.equal((await restored.doc(kept).get()).data().displayName, 'Fixture')
  assert.equal((await restored.doc(removed).get()).exists, true)
  assert.equal((await restored.doc(part).get()).exists, true)
  // Restore stays isolated until a newer closure record has been replayed.
  await restored.doc(lock).set(ledger)
  await removePrimaryRecords(restored,'sample-deleted')
  assert.equal((await restored.doc(removed).get()).exists, false)
  assert.equal((await restored.doc(part).get()).exists, false)
  await assert.rejects(createAccountStore(restored).createProfile('sample-deleted',
    { displayName: 'Stale write' }, 1, Date.now()), /Account closed/)
  assert.equal((await restored.doc(kept).get()).data().displayName, 'Fixture')
  console.log('Restore drill passed. Snapshot restored, newer closure replayed, stale write denied, unrelated profile retained.')
} finally {
  await Promise.allSettled(clients.map(client => client.terminate()))
  await Promise.allSettled(instances.map(async service => {
    if (service.exitCode !== null || service.signalCode) return
    const exit = once(service, 'exit')
    service.kill()
    const force = setTimeout(() => service.kill('SIGKILL'), 5000)
    await exit
    clearTimeout(force)
  }))
  await rm(folder,{ recursive:true, force:true })
}
