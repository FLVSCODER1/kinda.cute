# Synthetic release readiness

Status: **not approved for public launch**

Production serves an installable app with email/password account creation,
verified sign-in, short first-time profile setup, profile editing, and a
Daily Seven discovery surface. Me edits only the signed-in owner's private card.
Card styles, prompts and additional JPEGs are stored under profile.card;
the cover and gallery share the existing 700 KiB encoded size budget.
Photo review and eligibility remain independent of these edits.
Settings → Verification reloads on expansion, manual refresh and return to the tab outside capture.
The authenticated Daily Seven endpoint returns pilot_closed without reading
any peer profiles. Keep this guard until all launch gates below are satisfied.
The fictional deck and enrollment lab remain protected-preview-only.
Use a synthetic account there: sign in, open Discover, reveal individual cards,
switch between Grid and Swipe, and open a profile. In Me, edit a prompt
and style, save, sign out and back in, and confirm the edits persisted.
Confirm Settings → Verification is unchanged. In production, expect an unavailable pack
with no fictional or peer profiles while the pilot is closed.

## Implemented and tested

- Exact account-domain gate: `student.allenisd.org`
- Independent enrollment, age, semester, graduation and suspension policy
- Three-month maximum evidence lifetime
- Leap-safe UTC age calculations
- Conservative peer eligibility with adult/minor contact closed
- Symmetric blocking and queued reporting policy
- Private notification categories, mute, global privacy and quiet hours
- Session revocation, expiry, isolation, erasure and emergency pause fixtures
- Distributed per-email signup/sign-in throttling with synthetic fail-closed tests
- Verified sign-in and private profile setup/edit flow
- One-time self-reported date of birth stored on the private profile; only calculated age
  is returned by the regular profile route. The owner export can include the birthday. Self-report is not eligibility evidence.
- Weighted Daily Seven ranking that fails closed on missing trusted eligibility,
  peer-age compatibility, opt-in, or moderation approval
- Private Skyward screenshot submission and separate age/enrollment staff queue, with reviewer-bound decisions and evidence deletion on decision/expiry.
- Optional one-time photo challenge and manually reviewed identity-match queue,
  restricted to admin-provisioned Firebase reviewer claims; original capture
  metadata is preserved only while pending, then the photo is deleted
- Contact-detail filtering and public-build separation
- Installable PWA manifest, platform icons, mobile safe-area layout, and static-only offline shell

The full local suite covers synthetic identities and stores. The throttle and
account setup require a working Firestore database and quota verification in
the deployed project.

## Required before live enrollment

1. Configure the manual Skyward review policy with school-approved reviewer UIDs, cutoff dates, retention, consent, appeal and staff scope before collecting real submissions. A self-reported birthday
   or photo match alone cannot confirm age or enrollment.
2. Add a server-side publisher for `discoverableProfiles` that requires current
   eligibility, explicit opt-in, and moderation approval. Never query private
   profile drafts as discovery candidates.
3. Use durable shared storage on isolated deployed workers and rerun outage,
   race and deletion tests.
4. Verify deployed account deletion and all required moderation, reporting and blocking safeguards. See the [settings handoff](SETTINGS_HANDOFF.md) for the remaining gaps.
5. Exercise fictional end-to-end accounts on protected staging with
   accessibility and time-shift coverage.
6. Approve rollback and emergency-disable procedures with named operational
   owners.
7. Approve the manual identity-review process, reviewer provisioning, source
   access, retention/TTL configuration and staff training before collecting
   real students' photos.

## Launch gate

Keep real-student discovery and interaction unavailable until every item above
has a named owner and recorded evidence. A passing simulation, working domain
gate or successful account creation alone is not launch approval.

### Returning-student regression check

Delay GET /api/profile and verify setup stays hidden until the response.
A completed profile opens Discover directly. Check tap, swipe, keyboard,
reduced motion, card reveal, edit/save and sign-out on the protected preview.
Existing practice answers remain private and editable under Me.
No sample profiles ship in production.

## Account safeguards rollback

Before deployment, retain the last verified versions of both apps and their configuration. Test the candidate with synthetic data. Run Node tests and builds in both directories. Check the student service worker revision and the moderator client mode. The automated rebuild tests cover production, preview and production again. Browser checks exercise the offline shell. The initial compressed size budget covers the student HTML, main JavaScript and CSS only.

If a regression appears, pause sensitive operations, disable scheduled apply and retries, and drain in-flight workers. Preserve closure markers, session revocations, staff holds and the audit log. Never restore a build that ignores active revocations or restrictions while serving traffic. Keep the service paused until the compatible version has passed fresh-session, revoked-session, hold, erasure and cache checks. Restore both projects to compatible versions. Verify configuration and the installed worker on a previously used browser. Reconcile outstanding closures before reopening. A code rollback cannot reverse deleted data.
