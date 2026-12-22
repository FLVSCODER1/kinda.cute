# Firebase account backend foundation

This backend follows the server-only Firebase Admin pattern used by
`FLVSCODER1/linkup-app-v1`, while keeping kinda.'s product model separate.
There are no match or chat endpoints in this foundation. The Daily Seven
endpoint explicitly returns pilot_closed and no peer data.

## What exists

- `api/account.mjs` restricts registration to the exact student email domain,
  sends a Firebase verification email, and removes the account if delivery
  fails and Firebase confirms deletion. A Firestore transaction limits each
  normalized email to three signup attempts per hour; its document ID is a
  keyed hash, not the email address.
- `api/session.mjs` signs in existing accounts, rejects unverified addresses,
  and limits each normalized email to ten attempts per 15 minutes. It returns
  the Firebase ID token and a server-derived student/reviewer role. Student
  accounts require the exact student domain; other domains require the
  admin-provisioned reviewer claim. The page keeps the token in memory and does
  not persist it or the refresh token. Reloading requires signing in again.
- `api/profile.mjs` is a Vercel Node function with `GET`, one-time `POST`
  setup, and `PUT` profile-edit operations. Initial setup stores a self-reported
  date of birth on the private profile; the API returns
  only the calculated age, never the date itself. Editing cannot change it.
- `api/daily-seven.mjs` is a read-only, authenticated recommendation endpoint.
  Its launch guard returns no peer profiles even when test data exists.
- `api/verification-challenge.mjs`, `api/verification.mjs`, and
  `api/verification-review.mjs` support optional human identity review. A
  student gets a one-time code, takes a new JPEG with the code visible, and
  submits the original bytes. The photo and its EXIF remain private while a
  request is pending; a reviewer with an admin-provisioned Firebase claim
  compares it manually against the authorized school source. Approval only
  records an identity-match decision. It does not create age or enrollment
  evidence and does not enable Daily Seven eligibility. These endpoints are
  production-only; Preview is disabled to prevent collecting real student
  photos in an environment that shares Firebase.
- Firebase ID tokens are verified on the server with revocation checks.
- Student account/profile/discovery/identity-review requests require a verified
  address whose exact domain is `student.allenisd.org`. Reviewer APIs require
  the admin-provisioned reviewer claim instead.
- Private drafts include a display name, bio, interests, a JPEG photo, and an
  optional discovery opt-in. The self-reported birth date is stored separately
  from the profile. Identity, verification evidence and moderation state are
  never accepted from the client.
- `discoverableProfiles` is a server-managed, minimized projection, not a
  mirror of private drafts. Only a trusted eligibility and moderation
  integration may create or update it. The current backend does not populate
  this collection, so Daily Seven stays empty until that integration exists.
- Identity review never uses facial recognition. Only verified student-domain
  accounts can submit; only accounts with the server-verified
  `verificationReviewer: true` custom claim can access the review queue. Pending
  photo bytes, challenge code, email and display name are deleted when a
  reviewer records a decision. A minimal decision status and reviewer/time
  record remains.
- `server/discovery.mjs` ranks up to seven candidates using equivalent
  interests (exact label weight 3, related hobby weight 1). Eligibility,
  age-gap policy, explicit opt-in, and moderation approval are filters, never
  ranking weights. The endpoint does not return account IDs or birth dates.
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
   Authentication, the Cloud Firestore API, and a Native-mode Firestore database.
   Preview and production share accounts, profile
   drafts, and rate-limit records when configured to this same project. Do not
   use preview with real student accounts or data.
2. Deploy `firestore.rules` before placing any records in Firestore.
3. Configure `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, and
   `FIREBASE_PRIVATE_KEY` as server-only Vercel variables for both Preview and
   Production. These credentials are also required for the signup/sign-in
   throttles and point both environments at the same project.
4. Configure `FIREBASE_WEB_API_KEY` for account creation and sign-in.
5. Add the trusted `verifiedEligibility` provider and reviewed, opted-in
   `discoverableProfiles` publisher before showing real profiles. Add token
   refresh/revocation testing, session/CSRF policy, account erasure, profile
   review, moderation and incident response before live use.

## Firestore server-only data shape

The browser never reads or writes these collections. The shipped
`firestore.rules` denies all direct client access; Vercel functions use the
Firebase Admin SDK.

- `profiles/{uid}`: private draft including discovery consent, `firstName`
  (also `displayName`), `lastName`, immutable self-reported `birthDate` (UTC
  milliseconds), and server-only `photoVerified`. New profiles start false.
  The reviewer sees the full name; approval sets true atomically with the
  decision. Do not edit the flag manually: the review request is authoritative.
  Neither names nor photo approval establish enrollment or verified age.
- `accountSetup/{uid}`: legacy fallback only. Saving a profile copies its
  original date and reflects the existing review decision without deleting
  legacy records. Add a missing surname via Edit profile before requesting
  review. Older first-name-only pending requests need rejection and resubmission.
  Keep surnames and dates out of discovery projections.
- `backendRateLimits/{keyed-id}`: server-managed rate-limit windows.
- `identityVerificationChallenges/{uid}`: server-only one-time code and
  creation/expiry timestamps; the code expires after 10 minutes and is consumed
  by one submission.
- `identityVerificationRequests/{uid}`: server-only pending request and the
  original JPEG (maximum 2 MiB, 2,097,152 bytes). Data URLs up to 900,000
  characters stay inline. Larger ones are split across three private documents
  under `identityVerificationRequests/{uid}/identityVerificationRequests/{0,1,2}`.
  Each part uses the same collection group and expiresAt for independent TTL;
  deleting a parent alone does not delete its children. Use the transactional
  cleanup paths, including for future account erasure. Check TTL on staging.
  The API allows 3 MiB of JSON to account for base64. While pending, the request expires
  after seven days. The decision transaction removes the photo, code, contact
  fields and expiry timestamp; only the decision and reviewer audit fields
  remain.
- `verifiedEligibility/{uid}`: written only by a trusted verification
  integration. Daily Seven requires verified `birthDate`, `ageVerified`,
  `campus`, `emailVerified`, `emailDomain`, `currentStudent`, `suspended`,
  `reviewRequired`, `verifiedAt`, `recheckAt`, and `graduationAt` fields.
- `discoverableProfiles/{uid}`: written only by a trusted publisher after
  eligibility, explicit consent and moderation review. It contains
  `optedIn: true`, `moderationStatus: "approved"`, and a minimized `profile`
  object with `displayName`, `bio`, `interests`, and a JPEG `photo`.

Do not manually copy private profile drafts into `discoverableProfiles`.
Until the trusted verification and publishing integrations are connected,
Daily Seven correctly returns an empty list.

Configure Firestore TTL on the `expiresAt` timestamp field for the
`identityVerificationChallenges` and `identityVerificationRequests` collection
groups. The API also removes expired pending requests when review/status
operations run, but TTL is required so abandoned submissions are deleted even
when nobody returns to the app. Each account can request a verification code
six times per 24-hour window starting with its first request. Retrying a photo
with the same valid code does not count as another code request.
Challenge lifetime is 10 minutes; pending
photos expire after seven days.

Verification looks up only the display name in the active profile collection.
Status checks and bounded cleanup read metadata and delete expired pending
requests in the same Firestore transaction. This protects a replacement
submission at the same document path. These checks do not replace TTL.
Run `node --test test/verification-store.test.mjs` for offline regression tests.

### Manual reviewer provisioning

For an account created in Firebase Authentication, sign in with the account's
email and password (8–128 characters). An unverified account can then select
**Resend verification email**. Open the Firebase link and sign in again.
This action rechecks the password, counts toward sign-in limits and allows
three resend requests per address per hour. It never assigns a reviewer role
or returns a session token. Reviewer authorization is a separate staff step.

Reviewers sign in through the same page using an already provisioned,
verified Firebase account. The sign-in API accepts non-student domains only
when both the verified ID token and current Firebase user record contain
`verificationReviewer: true`. Assign that claim only from a trusted Admin SDK
environment to authorized staff; never expose claim assignment in the app.
When changing claims, preserve other existing claims and revoke refresh tokens
so old role tokens stop working. Keep reviewer accounts and the school source
access limited to authorized staff.

The review page displays the submitted verified account email, profile full
name, server submission time, random code and original JPEG. Reviewers compare
the person/code against the school source manually; the app does not connect to
that source. The original may contain location/device metadata. Students are
warned before submission, and the original is removed immediately after the
decision. Do not retain local downloads or use automated face recognition.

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

### Age and enrollment review (not enabled for live accounts)

The Review tab uses /api/enrollment. The default handler returns unavailable
before opening Firebase. Never accept evidence or a reviewer UID from a browser.
Use only synthetic fixtures until authorized school access, reviewer scope,
consent, data retention and the launch checklist are approved.

1. After photo approval a verified student with a complete private profile may
   request a check. A pending enrollmentReviews/{uid} request expires logically
   after seven days. This is not physical deletion; establish retention before use.
2. The same non-student Firebase moderator signs in with the existing
   verificationReviewer claim in both token and current account. The queue
   exposes opaque IDs, not records. Check requests are bound to a request ID.
3. Only staff explicitly authorized for this purpose may use the manual
   Skyward comparison. The default endpoint remains disabled. The trusted
   server policy requires reviewerUids (existing staff UIDs), validUntil
   and graduationDates (school-approved year to UTC cutoff milliseconds).
   No student-supplied records, screenshots, IDs, credentials or uploads.
   Opening one request returns only the comparison fields and a five-minute
   reviewer-bound ticket. Check both names, student email, birth date,
   campus, active status and graduation year against the live authorized
   record. Select Unable to confirm if any item is missing or uncertain.
   No automated lookup occurs. Legacy pending requests without a binding
   must expire and be resubmitted.
4. The transaction rechecks the request and profile, preserves holds and records
   reviewedBy from the moderator session. Evidence expires at the earliest of
   90 days, policy validity or graduation. Unconfirmed checks allow retry after
   a day. A positive result does not publish a profile or enable interaction.
5. Before activation, test real permission revocation, school withdrawal,
   changes to account email, deletion and expiry in isolated staging. Establish
   a live revocation feed and audit retention; a snapshot is not ongoing proof.
