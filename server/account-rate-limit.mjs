import { createHmac } from 'node:crypto'

const RATE_LIMITS = {
  recovery: { count: 3, windowMs: 60 * 60 * 1000 },
  signup: { count: 3, windowMs: 60 * 60 * 1000 },
  signin: { count: 10, windowMs: 15 * 60 * 1000 },
  resend: { count: 3, windowMs: 60 * 60 * 1000 },
}

async function consumeEmailRateLimit(store, email, secret, now, purpose) {
  if (!secret) throw new Error('Account rate-limit key is not configured.')
  const identifier = createHmac('sha256', secret)
    .update(`${purpose}:${email.trim().toLowerCase()}`)
    .digest('hex')
  const { count, windowMs } = RATE_LIMITS[purpose]
  return store.consumeRateLimit(`${purpose}-${identifier}`, now, count, windowMs)
}

export function consumeSignupRateLimit(store, email, secret, now) {
  return consumeEmailRateLimit(store, email, secret, now, 'signup')
}

export function consumeSigninRateLimit(store, email, secret, now) {
  return consumeEmailRateLimit(store, email, secret, now, 'signin')
}

export function consumeResendRateLimit(store, email, secret, now) {
  return consumeEmailRateLimit(store, email, secret, now, 'resend')
}

export function consumeRecoveryRateLimit(store, email, secret, now) {
  return consumeEmailRateLimit(store, email, secret, now, 'recovery')
}
