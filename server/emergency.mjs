// Applies to new requests in the running deployment, including reviewer calls.
export function emergencyPaused(res) {
  if (process.env.KINDA_EMERGENCY_PAUSE !== '1') return false
  res.setHeader('Cache-Control', 'private, no-store')
  res.status(503).json({ status: 'paused', error: 'Service paused for safety. Try again later.' })
  return true
}
