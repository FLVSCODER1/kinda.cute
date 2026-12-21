# Pilot verification feasibility

**Decision**  Email/password account creation exists, but no reviewed option establishes all required age, campus and enrollment facts or permission to use them for this pilot. Keep discovery and student interactions unavailable until that is resolved. No provider integration or paid resource is active for these tests.

| Candidate | Evidence available | Remaining gap |
| --- | --- | --- |
| [Google OpenID Connect](https://developers.google.com/identity/openid-connect/openid-connect) | A validated subject, email verification status and sometimes a Workspace domain | These claims do not establish age, school, enrollment, semester renewal or graduation. |
| [Clever Secure Sync](https://dev.clever.com/docs/ss-design) | The roster model distinguishes a primary school from other schools where a student takes classes. Some fields are restricted. | No district approval or access established. Confirm eligibility for this use, data availability, sync latency and authoritative dates. Section membership alone is insufficient. |
| [SheerID student eligibility](https://developer.sheerid.com/concepts) | A general high school segment starts at 16. A separate US segment covers college admits. | This does not establish coverage for all ages 14–18 or the needed campus, graduation and revocation evidence. |

[Allen ISD's published account policy](https://www.allenisd.org/o/pes/page/allen-isd-acceptable-use-policy) describes educational use of district email and prohibits commercial use of district resources. Accounts also cover younger grades. Do not use district credentials or request roster data without confirming permission and the applicable campus policy. No permission is assumed.

## Integration boundary

The adapter in `server/enrollment-provider.mjs` is server-only. Its dependencies are interfaces, with synthetic implementations in `test/enrollment-provider.test.mjs`. Run `node --test test/enrollment-provider.test.mjs` locally. No vendor integration is active.

- Bind each source to a single opaque internal subject through verified linking. Never link on a browser-provided ID, name or email. Each lookup must supply a stable revision, verification time and exclusive validity cutoff in epoch milliseconds.
- The account source consumes the one-use proof and supplies mailbox, suspension and review status. The age source supplies independently verified whole years and must expire or update at birthday boundaries. Do not persist source documents.
- The account source must supply the exact verified domain `student.allenisd.org`. Account deactivation is a revocation signal but is not treated as proof of age or current primary campus.
- Server policy caps every session by a 90-day recheck, the provider evidence validity, the semester cutoff and the graduation cutoff. A deactivated, suspended or out-of-date account cannot issue or retain a session.
- The roster source must confirm current student status, primary campus, next semester cutoff and individual graduation cutoff. The simulated calendar is not a substitute for real school dates.
- The [session service](SESSIONS.md) applies eligibility to the combined record. Earliest expiry wins. Each source must change its revision permanently on revocation. A failed lookup denies access and ends the session on use.

## Before live use

Prove permitted use and coverage with a supported test tenant. Test subject binding, a mid-semester transfer, stale feeds, a graduation date change, immediate withdrawal and reinstatement across instances. Identify how fast revocations arrive and who can resolve errors. If a source cannot supply a required fact, keep access closed. Choosing an auth or media storage backend does not resolve this dependency.
