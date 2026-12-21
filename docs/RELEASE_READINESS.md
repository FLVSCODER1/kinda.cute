# Synthetic release readiness

Status: **not approved for public launch**

Production serves an installable app shell with email/password account creation, verified sign-in, and private profile-draft setup. Account creation checks the `student.allenisd.org` domain; it does not verify age or current campus. The fictional Daily Seven and enrollment lab are included only in protected preview builds. There are no live discovery, match, or messaging services.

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
- Verified sign-in and private profile-draft setup flow
- Contact-detail filtering and public-build separation
- Installable PWA manifest, platform icons, mobile safe-area layout, and static-only offline shell

The most recent full local suite passed 103 tests. The throttle uses Firestore
and requires quota verification in the deployed Spark project.

## Required before live enrollment

1. Add a production eligibility adapter that receives only verified evidence.
2. Add an authoritative account adapter for the exact `student.allenisd.org` domain and revocation.
3. Use durable shared storage on isolated deployed workers and rerun outage, race and deletion tests.
4. Build real profile review, moderation, chat, reporting, blocking and account-deletion routes.
5. Exercise fictional end-to-end accounts on protected staging with accessibility and time-shift coverage.
6. Approve rollback and emergency-disable procedures with named operational owners.

## Launch gate

Keep student discovery and interaction unavailable until every item above has a named owner and recorded evidence. A passing simulation, working domain gate or successful account creation alone is not launch approval.
