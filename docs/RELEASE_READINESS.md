# Synthetic release readiness

Status: **not approved for public launch**

Production currently serves an installable, closed app shell. The fictional Daily Seven and enrollment lab are included only in protected preview builds. The shell has no account, profile, match, or messaging services.

## Implemented and tested

- Exact account-domain gate: `student.allenisd.org`
- Independent enrollment, age, semester, graduation and suspension policy
- Three-month maximum evidence lifetime
- Leap-safe UTC age calculations
- Conservative peer eligibility with adult/minor contact closed
- Symmetric blocking and queued reporting policy
- Private notification categories, mute, global privacy and quiet hours
- Session revocation, expiry, isolation, erasure and emergency pause fixtures
- Contact-detail filtering and public-build separation
- Installable PWA manifest, platform icons, mobile safe-area layout, and static-only offline shell

The full local suite passed 81 tests on December 20, 2026.

## Required before live enrollment

1. Confirm applicable school-account policies and any permission required for this use.
2. Verify Persona's permitted-use terms and coverage for the specific 14–18 age range and required rechecks.
3. Add a production Persona adapter that receives only verified vendor evidence.
4. Add an authoritative account adapter for the exact `student.allenisd.org` domain and revocation.
5. Establish current primary Allen High enrollment independently; a district email domain alone cannot establish campus.
6. Use durable shared storage on isolated deployed workers and rerun outage, race and deletion tests.
7. Build real profile review, moderation, chat, reporting, blocking and account-deletion routes.
8. Complete trained-reviewer staffing, incident response, privacy, retention, appeal and Texas legal review.
9. Exercise fictional end-to-end accounts on protected staging with accessibility and time-shift coverage.
10. Approve rollback and emergency-disable procedures with named operational owners.

## Launch gate

Keep signup and live student access disabled until every item above has a named owner and recorded evidence. A passing simulation, working domain gate or successful age verification alone is not launch approval.
