import { pathToFileURL } from 'node:url'

import { sweep } from '../server/retention.mjs'
export { sweep, expired } from '../server/retention.mjs'

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const { getFirebaseAccountService } = await import('../server/firebase-admin.mjs')
    const args = process.argv.slice(2)
    const apply = args.length === 1 && args[0] === '--apply' &&
      Boolean(process.env.FIREBASE_PROJECT_ID) &&
      process.env.CONFIRM_RETENTION_PROJECT === process.env.FIREBASE_PROJECT_ID
    if (args.length && !apply) throw new Error()
    const { db } = getFirebaseAccountService()
    console.log({ mode: apply ? 'removed' : 'dry run', batches: await sweep(db, { apply }) })
  } catch {
    console.error('Retention run incomplete. Recheck project, permissions and expiry policy before retrying.')
    process.exitCode = 1
  }
}
