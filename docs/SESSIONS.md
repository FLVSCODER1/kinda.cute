# Prelaunch sessions

Run `node --test test/sessions.test.mjs` on Node 24+. No environment variables, accounts, live provider or network are required. The provider fixtures live under `test/` and the SQLite fixtures and logout worker under `fixtures/`. Static builds omit the fixtures and session module. The Firebase profile API is a separate, closed backend foundation (`KINDA_BACKEND_ENABLED` defaults off); it does not yet issue these sessions or provide sign-in.

## Provider contract

Inject one trusted provider per service. The server selects it. The browser cannot choose an issuer or supply enrollment facts.

- `consume(proof)` verifies a short-lived proof and atomically spends it once. Return an opaque, stable subject ID or null. The real adapter must validate origin, audience, binding to the initiating session, freshness and replay protection.
- `lookup(subject)` returns null or a fresh snapshot with the same subject, a nonempty revision string and an enrollment record. Change the revision permanently on account-wide revocation or loss of eligibility, including when access is later restored. Recompute age at lookup. Supply verifiedAt, recheckAt and graduationAt as UTC epoch milliseconds. The simulator's day numbers are only for the browser demo.
- Missing evidence and lookup failures deny access. Never use a local profile, mailbox suffix, cached claim or user-supplied flag as a fallback.

## Storage and permissions

A session keeps the token digest, subject, revision, issue time and absolute expiry. The service returns the opaque token only at issuance. The provisional lifetime is 15 minutes, capped by recheck and graduation. There is no sliding renewal. Revoking a token ends that session. The service checks current evidence again during authorization.

The synthetic session service supports only `draft:read` and `draft:write`. The Firebase profile endpoint separately saves an owner-scoped draft after current Firebase account and server-written age eligibility checks. No permissions exist for signup, discovery, matches, messages, or moderation. A successful account check still requires profile review before any visibility.

## Storage contract and recovery

Pass an explicit shared store and a separate `store.permits` adapter. The permit contains just the digest and absolute expiry. Both records must exist and agree before and after the provider lookup. Issue returns a token only after both inserts succeed and the session is still active. A missing or inconsistent half denies access and triggers cleanup.

| Operation | Session store | Permit store |
| --- | --- | --- |
| Insert | `insert(digest, session, generation)` | `insert(digest, expiresAt, now, epoch)` |
| Read | `get(digest)` returns the session | `get(digest)` returns the numeric expiry |
| Remove | `remove(digest)` | `remove(digest)` |

Use create-only writes, strongly consistent reads and idempotent deletion. Inserts and removals must acknowledge success with boolean true. Return null or undefined for an absent key. Throw on an outage. Support concurrent workers, enforce expiry on reads and purge expired records in both stores even without new traffic. A late insert after a timeout may leave an orphan until expiry. Never recreate a deleted half from the surviving record, including after backup restoration.

Await `revoke(token)`. The service tries both deletions. True means at least one store confirmed absence, ending access even if the other still needs cleanup. False means neither confirmed it. A token may still work after recovery in this case. Retry revocation through a trusted caller and never report a confirmed logout on failure. Denial of a single request alone does not prove durable revocation. Calls have a five-second timeout per dependency by default. Adapters must also enforce their own deadlines and cancel outstanding network requests.

## Account deletion and session cleanup

Only the session step below is implemented, using synthetic stores. There is no account deletion route or deployed cleanup worker. Never accept a subject supplied by a browser as authority to delete data.

1. Verify the requester and resolve the subject from trusted server records. Disable access at the identity provider, invalidate its revision and stop new proofs before starting. Keep it disabled throughout retries.
2. Call `eraseSessions(store, subject)` from trusted maintenance code. The primary store must advance its issuance generation, queue the subject’s permit digests and delete all their session rows in one transaction. A false result means retry. A true result confirms the primary transaction only.
3. Run `drainPermits(store)` until it reports an empty queue. Each call handles at most 64 digests. Delete the permit before acknowledging the queue item. A failed or lost acknowledgement leaves the digest for retry after restart. Configure deadlines and retry backoff in the deployed maintenance worker.
4. Before any live rollout, inventory profiles, media, messages, verification providers, moderation holds, backups and log exports. Assign deletion owners and retention limits, check outstanding work and test restoration without reviving deleted subjects. Do not report account erasure from a session result alone.

Read `store.generation()` before consuming a proof. Create the permit first and require the primary insert to atomically compare the captured generation with the current one. A late permit has no subject and cannot grant access alone. Sweep orphaned permits at expiry. A store-wide generation avoids keeping deleted subject IDs. Concurrent sign-ins for other subjects may need a fresh proof. Existing sessions for other subjects continue working.

The project drain listing returned no entries on December 20, 2026. The team metadata did not establish the active [runtime log retention](https://vercel.com/docs/observability/runtime-logs) or trace settings. Verify them before processing real records. Local erasure cannot delete hosting logs.

## Emergency shutdown

Read `store.permits.epoch()` before consuming a proof. Require a positive safe integer when open and return no value when paused. The permit insert must atomically check the same epoch is still open. Permit reads must withhold records while paused. Only the test fixture starts open. A real adapter must start closed until explicitly enabled by a trusted operator.

The fixture's maintenance controls are separate from the application service. `pause()` closes issuance, increments the epoch and deletes outstanding permits in one transaction. `resume()` permits fresh checks only. Reopening cannot restore old tokens or complete an earlier generation's pending proof. `sweep(now)` removes expired records without needing a new login. There is no live scheduler or administrative endpoint.

## Cloud readiness

The SQLite fixtures use two temporary files on one machine. Tests exercise fresh Node processes, separate connections, partial deletion during an in-flight draft check, restart, retry, stale permit data, suspension and timeouts. Expired fixture rows are swept on insert or explicit maintenance. The fixture is excluded from deployment. No cloud database or file storage is connected.

Before selecting a production backend, confirm its use is approved and isolate synthetic testing from production. The two records can use separate collections in one database, but a database-wide outage can affect both. Test separate failure domains if independent availability is required. No second paid service is assumed.

Before opening an account route, repeat the recovery tests on isolated deployed workers, including interrupted writes and retry after a shared outage. Verify scheduled deletion and restoration behavior. Enforce authorization atomically with protected writes, add protected cookie transport, request forgery defenses and rate limits, and keep raw proofs, tokens, verification documents and identity records out of logs.
