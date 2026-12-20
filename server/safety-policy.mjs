function pairKey(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string' || left === right) return null
  return [left, right].sort().join('\u0000')
}

export function createSafetyPolicy() {
  const blocked = new Set()
  const reports = []

  return {
    block(left, right) {
      const key = pairKey(left, right)
      if (!key) return false
      blocked.add(key)
      return true
    },
    unblock(left, right) {
      const key = pairKey(left, right)
      return key ? blocked.delete(key) : false
    },
    canInteract(left, right) {
      const key = pairKey(left, right)
      return Boolean(key && !blocked.has(key))
    },
    report({ reporter, subject, category, text, severity = 'routine' }) {
      if (!pairKey(reporter, subject) && reporter !== subject) return null
      if (!['routine', 'urgent', 'critical'].includes(severity)) return null
      if (!['harassment', 'safety', 'impersonation', 'contact'].includes(category)) return null
      const id = String(reports.length + 1)
      reports.push({
        id,
        reporter,
        subject,
        category,
        text: typeof text === 'string' ? text.slice(0, 2000) : '',
        severity,
        state: 'queued',
        createdAt: Date.now(),
      })
      return id
    },
  }
}
