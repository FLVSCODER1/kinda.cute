# Synthetic release readiness

Status: **not approved for public launch**

Production serves an installable app with email/password account creation,
verified sign-in, short first-time profile setup, profile editing, and a
private Daily Seven practice pack. Tap or swipe the foil to deal a profile
card and six private prompt cards. Answers are editable in Me, saved with
the private profile and never included in discovery projections. Me shows only the signed-in owner's card.
Review reloads on entry, manual refresh and return to the tab outside capture.
The authenticated Daily Seven endpoint returns pilot_closed without reading
any peer profiles. Keep this guard until all launch gates below are satisfied.
The fictional deck and enrollment lab remain protected-preview-only.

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
  is returned, and it is not used as eligibility evidence
- Weighted Daily Seven ranking that fails closed on missing trusted eligibility,
  peer-age compatibility, opt-in, or moderation approval
- Optional one-time photo challenge and manually reviewed identity-match queue,
  restricted to admin-provisioned Firebase reviewer claims; original capture
  metadata is preserved only while pending, then the photo is deleted
- Contact-detail filtering and public-build separation
- Installable PWA manifest, platform icons, mobile safe-area layout, and static-only offline shell

The full local suite covers synthetic identities and stores. The throttle and
account setup require a working Firestore database and quota verification in
the deployed project.

## Required before live enrollment

1. Approve manual school-record review, staff scope, cutoff dates and expiry
   policy before activating the disabled endpoint. A self-reported birthday
   or photo match alone cannot confirm age or enrollment.
2. Add a server-side publisher for `discoverableProfiles` that requires current
   eligibility, explicit opt-in, and moderation approval. Never query private
   profile drafts as discovery candidates.
3. Use durable shared storage on isolated deployed workers and rerun outage,
   race and deletion tests.
4. Build real mutual-consent interactions, moderation, reporting, blocking and
   account-deletion routes before enabling likes, matches, or messaging.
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

Use a synthetic verified session and delay GET /api/profile. Confirm the setup
panel stays hidden until a successful response with no completed profile.
A saved profile must go directly to the sealed pack. Check both swipe directions,
tap, keyboard, reduced motion, card reveal, edit/save, replay and sign-out.
Only the pack animations are shared with the demo; no sample profiles ship.

### Solo beta check

On protected Preview, open the original demo for fictional profiles and simulated
matches. Choose Try the account beta to test the signed-in layout with a fictional
profile, including pack replay, editing prompts and review status. Changes stay in
memory and reset on reload. No real accounts, photos or verification submissions
are needed. The account build does not ship the fixture or fictional deck.
