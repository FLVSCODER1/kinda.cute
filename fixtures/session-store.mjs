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
    close: () => db.close()
  }
}
