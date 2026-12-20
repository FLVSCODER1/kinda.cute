# Closed Firebase backend foundation

This backend follows the server-only Firebase Admin pattern used by
`FLVSCODER1/linkup-app-v1`, while keeping kinda.'s product model separate.
There are no match, chat, or public-profile endpoints in this foundation.

## What exists

- `api/profile.mjs` is a Vercel Node function with `GET` and `PUT` operations.
- Firebase ID tokens are verified on the server with revocation checks.
- Requests require a verified address whose exact domain is
  `student.allenisd.org`.
- Profile reads/writes additionally require a fresh, server-written Persona
  eligibility record in `accountEligibility/{uid}`.
- Only a draft `displayName`, `bio`, and interest list can be saved. Identity,
  email, birth date, verification evidence and moderation state are never
  accepted from the client or stored in the profile.
- Profile API requests are same-origin, uncached, size-limited, and rate-limited
  using Firestore transactions.
- Firestore client access is denied for every collection. Trusted Vercel
  functions use Admin credentials.
- `KINDA_BACKEND_ENABLED` is false unless explicitly set to `true`.

## Eligibility record contract

Only a trusted server adapter may write
`accountEligibility/{firebaseUid}`. The record contains:

```json
{
  "status": "verified",
  "provider": "persona",
  "ageYears": 16,
  "verifiedAt": 1797800000000,
  "validUntil": 1805576000000
}
```

`ageYears` must be 14–18. `validUntil` must be in the future, no more than 90
days after verification, and should be shortened to the next birthday or any
earlier provider/account cutoff. Do not store birth dates, identity documents,
Persona inquiry payloads, or raw vendor responses. No Persona integration is
connected yet, and no user-facing route can create this record.

The verified email proves control of an account at the configured domain, not
current school/campus enrollment. Account deactivation is checked through
Firebase token revocation, but operational propagation and account deletion
must be tested before live use.

## Configuration and local checks

1. Create isolated Firebase projects for preview and production; enable Firebase
   Authentication and Firestore in each. Do not use a personal production
   project for tests.
2. Deploy `firestore.rules` before placing any records in Firestore.
3. Configure `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, and
   `FIREBASE_PRIVATE_KEY` as server-only Vercel variables. Use different service
   accounts/projects for preview and production.
4. Keep `KINDA_BACKEND_ENABLED=false`. The API returns 503 while closed.
5. Add a verified Persona integration, token refresh/revocation testing,
   session/CSRF policy, account erasure, profile review, moderation and incident
   response before considering enabling any account route.

Run `npm test` and `npm run build`. These tests use injected synthetic identity
and data stores; they do not contact Firebase or Persona.
