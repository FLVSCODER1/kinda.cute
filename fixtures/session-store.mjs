import { DatabaseSync } from 'node:sqlite'

// Synthetic tests only. Two independent connections can share a temporary file.
export function testStore(path = ':memory:') {
  const db = new DatabaseSync(path)
  db.exec(`
    CREATE TABLE IF NOT EXISTS sessions (
      digest TEXT PRIMARY KEY, subject TEXT NOT NULL, revision TEXT NOT NULL,
      issuedAt INTEGER NOT NULL, expiresAt INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS expiry ON sessions(expiresAt);
  `)
  // A second file lets tests take either store offline independently.
  const permits = new DatabaseSync(path === ':memory:' ? path : path + '.permits')
  permits.exec(`
    CREATE TABLE IF NOT EXISTS permits (
      digest TEXT PRIMARY KEY, expiresAt INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS expiry ON permits(expiresAt);
    CREATE TABLE IF NOT EXISTS access_state (
      id INTEGER PRIMARY KEY CHECK (id = 1), epoch INTEGER NOT NULL, paused INTEGER NOT NULL
    ) STRICT;
    INSERT OR IGNORE INTO access_state VALUES (1, 1, 0);
  `)
  const purgePermits = permits.prepare('DELETE FROM permits WHERE expiresAt <= ?')
  const epoch = permits.prepare('SELECT epoch FROM access_state WHERE id = 1 AND paused = 0')
  const allow = permits.prepare(`
    INSERT INTO permits SELECT ?, ? FROM access_state WHERE id = 1 AND paused = 0 AND epoch = ?
  `)
  const read = permits.prepare('SELECT expiresAt FROM permits, access_state WHERE digest = ? AND paused = 0')
  const drop = permits.prepare('DELETE FROM permits WHERE digest = ?')
  const purge = db.prepare('DELETE FROM sessions WHERE expiresAt <= ?')
  const insert = db.prepare('INSERT INTO sessions VALUES (?, ?, ?, ?, ?)')
  const get = db.prepare('SELECT subject, revision, issuedAt, expiresAt FROM sessions WHERE digest = ?')
  const remove = db.prepare('DELETE FROM sessions WHERE digest = ?')
  return {
    insert(key, { subject, revision, issuedAt, expiresAt }) {
      purge.run(issuedAt)
      return insert.run(key, subject, revision, issuedAt, expiresAt).changes === 1
    },
    get: key => get.get(key),
    remove(key) {
      remove.run(key)
      return true
    },
    // Maintenance controls stay outside the application service.
    sweep(now) {
      purge.run(now)
      purgePermits.run(now)
    },
    pause() {
      permits.exec('BEGIN IMMEDIATE')
      try {
        permits.exec('UPDATE access_state SET paused = 1, epoch = epoch + 1; DELETE FROM permits; COMMIT')
      } catch (error) {
        permits.exec('ROLLBACK')
        throw error
      }
    },
    resume() {
      permits.exec('UPDATE access_state SET paused = 0')
    },
    permits: {
      epoch: () => epoch.get()?.epoch,
      insert(key, expiresAt, now, generation) {
        purgePermits.run(now)
        return allow.run(key, expiresAt, generation).changes === 1
      },
      get: key => read.get(key)?.expiresAt,
      remove(key) {
        drop.run(key)
        return true
      }
    },
    close() {
      db.close()
      permits.close()
    }
  }
}
