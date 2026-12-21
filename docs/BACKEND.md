# Firebase account backend foundation

This backend follows the server-only Firebase Admin pattern used by
`FLVSCODER1/linkup-app-v1`, while keeping kinda.'s product model separate.
There are no match, chat, or public-profile endpoints in this foundation.

## What exists

- `api/account.mjs` restricts registration to the exact student email domain,
  sends a Firebase verification email, and removes the account if delivery
  fails and Firebase confirms deletion. A Firestore transaction limits each
  normalized email to three signup attempts per hour; its document ID is a
  keyed hash, not the email address.
- `api/session.mjs` signs in existing accounts, rejects unverified addresses,
  and limits each normalized email to ten attempts per 15 minutes. It returns
  only the Firebase ID token after verifying the exact domain and email status;
  the page keeps that token in memory and does not persist it or the refresh
  token. Reloading the page requires signing in again.
- `api/profile.mjs` is a Vercel Node function with `GET` and `PUT` operations.
- Firebase ID tokens are verified on the server with revocation checks.
- Requests require a verified address whose exact domain is
  `student.allenisd.org`.
- Drafts include a display name, bio, interests and a JPEG photo. Identity,
  email, birth date, verification evidence and moderation state are never
  accepted from the client or stored in the profile.
- Profile API requests are same-origin, uncached, size-limited, and rate-limited
  using Firestore transactions.
- If Firestore is unavailable or a signup/sign-in limit is reached, the
  request fails closed before contacting Firebase Authentication. On the Spark
  plan, this uses the project's free Firestore quota; requests can be denied
  when that quota is exhausted, but billing is not enabled automatically.
- Rate-limit records include an `expiresAt` field, but Firestore does not delete
  them from that field alone. Configure TTL or a bounded cleanup before live
  use, and verify that cleanup stays within the Spark quota.
- Firestore client access is denied for every collection. Trusted Vercel
  functions use Admin credentials.

The verified email proves control of an account at the configured domain, not
current school/campus enrollment. Account deactivation is checked through
Firebase token revocation, but operational propagation and account deletion
must be tested before live use.

## Configuration and local checks

1. Use the single Firebase project selected for this deployment; enable Firebase
   Authentication and Firestore. Preview and production share accounts, profile
   drafts, and rate-limit records when configured to this same project. Do not
   use preview with real student accounts or data.
2. Deploy `firestore.rules` before placing any records in Firestore.
3. Configure `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, and
   `FIREBASE_PRIVATE_KEY` as server-only Vercel variables for both Preview and
   Production. These credentials are also required for the signup/sign-in
   throttles and point both environments at the same project.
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
5. Set the variables in Vercel for Preview and Production, then redeploy. Deploy
   `firestore.rules` and enable Email/Password sign-in in Firebase. Keep billing
   disabled to remain on Spark; when free quotas are exhausted, the backend
   should deny work rather than requiring a paid upgrade.

The password is sent only to the account API, which forwards it to Firebase.
The Firebase Web API key is not a private credential. Never place service-account
values in browser code or commit private keys.

Run `npm test` and `npm run build`. These tests use injected synthetic identity
and data stores; they do not contact Firebase.

## Cloudinary test (protected Preview only)

Use an isolated Cloudinary environment and a synthetic Firebase account.
Set server-only CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY,
CLOUDINARY_API_SECRET and CLOUDINARY_PREVIEW_UID (the synthetic account UID).
Only that UID on VERCEL_ENV=preview uses previewPhotoDrafts instead of profiles.
Missing credentials for the selected account fail closed. Other accounts and
production retain existing inline storage. No migration or discovery changes.

Exercise PUT then GET /api/profile with the test token and a generated JPEG.
Check that Firestore holds photoId instead of photo and an unsigned image
request fails. Replace the image and verify the old asset is gone. The API
returns the same JPEG data URL shape, never the signed delivery URL.
The fictional preview editor remains in-tab only.

Use only synthetic images: writes across providers are not atomic. Failed
commits or failed deletes can leave assets behind. Reconcile kinda/preview
against previewPhotoDrafts after testing. Require durable cleanup, erasure,
moderation and retention review before expanding beyond this test.
