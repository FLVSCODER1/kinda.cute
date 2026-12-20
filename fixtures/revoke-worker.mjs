// Synthetic test helper. Accept the generated test token on stdin only.
import { readFileSync } from 'node:fs'
import { testStore } from './session-store.mjs'
import { createSessionService } from '../server/sessions.mjs'

const [path, outage] = process.argv.slice(2)
const store = testStore(path)
try {
  if (outage === 'sessions' || outage === 'both') store.remove = () => { throw Error('offline') }
  if (outage === 'permits' || outage === 'both') store.permits.remove = async () => false
  const service = createSessionService({}, Date.now, store)
  const confirmed = await service.revoke(readFileSync(0, 'utf8'))
  process.stdout.write(confirmed ? 'confirmed' : 'unconfirmed')
} finally {
  store.close()
}
