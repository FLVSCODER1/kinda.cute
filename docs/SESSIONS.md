# Prelaunch sessions

Run `node --test test/sessions.test.mjs` on Node 24+. No environment variables, accounts, live provider or network are required. The provider fixtures live under `test/` and the SQLite fixture under `fixtures/`. Both static builds omit the fixtures and the session module. There is no sign-in endpoint.

## Provider contract

Inject one trusted provider per service. The server selects it. The browser cannot choose an issuer or supply enrollment facts.

- `consume(proof)` verifies a short-lived proof and atomically spends it once. Return an opaque, stable subject ID or null. The real adapter must validate origin, audience, binding to the initiating session, freshness and replay protection.
- `lookup(subject)` returns null or a fresh snapshot with the same subject, a nonempty revision string and an enrollment record. Change the revision permanently on account-wide revocation or loss of eligibility, including when access is later restored. Recompute age at lookup. Supply verifiedAt, recheckAt and graduationAt as UTC epoch milliseconds. The simulator's day numbers are only for the browser demo.
- Missing evidence and lookup failures deny access. Never use a local profile, mailbox suffix, cached claim or user-supplied flag as a fallback.

## Storage and permissions

A session keeps the token digest, subject, revision, issue time and absolute expiry. The service returns the opaque token only at issuance. The provisional lifetime is 15 minutes, capped by recheck and graduation. There is no sliding renewal. Revoking a token ends that session. The service checks current evidence again during authorization.

Only `draft:read` and `draft:write` are supported. The caller must use the stored owner of the target draft and enforce that owner in the data operation. No permissions exist for signup, discovery, messages, or moderation. A successful enrollment check still requires profile review.

The service requires an explicit store. Its operations may return promises. Insert must create a new digest only and acknowledge the write with true. Reads must return the latest committed record or no record. Removal must be idempotent and confirm absence with true. Await logout and check its result. A false result means revocation was not confirmed. Reads and issuance fail closed on storage errors. An outage can prevent deletion, so a rejected request alone does not prove permanent revocation.

The SQLite fixture uses isolated memory databases or separate connections to a temporary file for shared-state tests. A file on a single host cannot coordinate separate Vercel instances. No production database is configured. The last session read checks for logout during provider lookup. A future protected write must still enforce its own authorization atomically with the data change.

Before live use, verify durable revocation and expiry across instances, protected cookie transport, request forgery defenses and rate limits. Keep raw proofs, tokens, verification documents and identity records out of logs.
