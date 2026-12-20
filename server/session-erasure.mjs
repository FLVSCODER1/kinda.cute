// Trusted maintenance calls only. The caller must disable the provider subject
// before erasure, and keep it disabled across retries. No HTTP entry point.
export async function eraseSessions(store, subject) {
  if (typeof subject !== 'string' || !subject.trim()) return false
  try {
    return await store.eraseSubject(subject) === true
  } catch {
    return false
  }
}

// Work one bounded batch. A restart after deletion but before acknowledgement
// repeats the idempotent operation. Never return digests to the caller.
export async function drainPermits(store) {
  try {
    const pending = await store.pendingCleanup()
    if (!Array.isArray(pending) || pending.length > 64) return false
    for (const key of pending) {
      if (typeof key !== 'string' || !/^[a-f0-9]{64}$/.test(key)) return false
      if (await store.permits.remove(key) !== true) return false
      if (await store.finishCleanup(key) !== true) return false
    }
    const remaining = await store.pendingCleanup()
    return Array.isArray(remaining) && remaining.length === 0
  } catch {
    return false
  }
}
