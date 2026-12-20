# Firebase account backend foundation

This backend follows the server-only Firebase Admin pattern used by
`FLVSCODER1/linkup-app-v1`, while keeping kinda.'s product model separate.
There are no match, chat, or public-profile endpoints in this foundation.

## What exists

- `api/account.mjs` creates verified-domain Firebase accounts.
- `api/profile.mjs` is a Vercel Node function with `GET` and `PUT` operations.
- Firebase ID tokens are verified on the server with revocation checks.
- Requests require a verified address whose exact domain is
  `student.allenisd.org`.
- Only a draft `displayName`, `bio`, and interest list can be saved. Identity,
  email, birth date, verification evidence and moderation state are never
  accepted from the client or stored in the profile.
- Profile API requests are same-origin, uncached, size-limited, and rate-limited
  using Firestore transactions.
- Firestore client access is denied for every collection. Trusted Vercel
  functions use Admin credentials.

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
4. Configure `FIREBASE_WEB_API_KEY` for account creation and sign-in.
5. Add token refresh/revocation testing, session/CSRF policy, account erasure,
   profile review, moderation and incident response before live use.

## Firebase setup

1. In Firebase Authentication, open **Sign-in method** and enable **Email/Password**.
2. Open **Authentication > Settings > Authorized domains** and add the production
   and preview hostnames. Add `localhost` only for local testing.
3. Open **Project settings > General**. Copy the Web API Key into the Vercel
   `FIREBASE_WEB_API_KEY` environment variable.
4. Open **Project settings > Service accounts**, generate a private key, and set:
   - `FIREBASE_PROJECT_ID` to the Firebase project ID
   - `FIREBASE_CLIENT_EMAIL` to the generated service-account email
   - `FIREBASE_PRIVATE_KEY` to the generated private key
5. Set the variables in Vercel for Preview and Production separately, then redeploy.
   Deploy `firestore.rules` and enable Email/Password verification in Firebase.

The password is sent only to the account API, which forwards it to Firebase.
The Firebase Web API key is not a private credential. Never place service-account
values in browser code or commit private keys.

Run `npm test` and `npm run build`. These tests use injected synthetic identity
and data stores; they do not contact Firebase.
