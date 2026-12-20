# Synthetic release readiness

Status: **not approved for public launch**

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

The full local suite passed 80 tests on December 20, 2026.

## Required before live enrollment

1. Obtain written Allen ISD and district approval for the account, age and roster sources.
2. Add a production Persona adapter that receives only verified vendor evidence.
3. Add an authoritative account adapter for the exact `student.allenisd.org` domain and revocation.
4. Add an authoritative roster adapter for primary campus, active student status, semester and graduation.
5. Use durable shared storage on isolated deployed workers and rerun outage, race and deletion tests.
6. Build real profile review, moderation, chat, reporting, blocking and account-deletion routes.
7. Complete trained-reviewer staffing, incident response, privacy, retention, appeal and Texas legal review.
8. Exercise fictional end-to-end accounts on protected staging with accessibility and time-shift coverage.
9. Approve rollback and emergency-disable procedures with named operational owners.

## Launch gate

Keep signup and live student access disabled until every item above has a named owner and recorded evidence. A passing simulation, working domain gate or successful age verification alone is not launch approval.
