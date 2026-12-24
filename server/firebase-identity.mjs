import { registerSession } from './session-ledger.mjs'
export class FirebaseIdentityError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

export async function currentFirebaseIdentity(auth, idToken) {
  if (typeof idToken !== 'string' || idToken.length < 20 || idToken.length > 8192) {
    throw new FirebaseIdentityError(401, 'Sign in again to continue.')
  }

  let claims
  try {
    claims = await auth.verifyIdToken(idToken, true)
  } catch (error) {
    if ([
      'auth/argument-error',
      'auth/id-token-expired',
      'auth/id-token-revoked',
      'auth/invalid-id-token',
      'auth/user-disabled',
    ].includes(error?.code)) {
      throw new FirebaseIdentityError(401, 'Sign in again to continue.')
    }
    throw new FirebaseIdentityError(503, 'Account verification is temporarily unavailable.')
  }
  if (typeof claims.uid !== 'string' || !claims.uid) {
    throw new FirebaseIdentityError(401, 'Sign in again to continue.')
  }

  let user
  try {
    user = await auth.getUser(claims.uid)
  } catch (error) {
    if (error?.code === 'auth/user-not-found' || error?.code === 'auth/invalid-user-token') {
      throw new FirebaseIdentityError(401, 'Sign in again to continue.')
    }
    throw new FirebaseIdentityError(503, 'Account verification is temporarily unavailable.')
  }

  const email = typeof user.email === 'string' ? user.email.trim().toLowerCase() : ''
  if (user.disabled || user.emailVerified !== true ||
      typeof claims.email !== 'string' ||
      claims.email.trim().toLowerCase() !== email ||
      claims.email_verified !== true) {
    throw new FirebaseIdentityError(403, 'A current verified account is required.')
  }
  if (email.endsWith('@student.allenisd.org')) {
    const session = await registerSession(auth, claims, idToken)
    if (session === false) throw new FirebaseIdentityError(401, 'Sign in again to continue.')
    if (session) return { uid: claims.uid, email, claims, user, session }
  }
  return { uid: claims.uid, email, claims, user }
}

export function isVerificationReviewer(identity) {
  return identity?.claims?.verificationReviewer === true &&
    identity?.user?.customClaims?.verificationReviewer === true
}
