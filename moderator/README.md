# Kinda reviewer site

Vercel project kindamod, root moderator/, no framework. Keep the existing
student project's root at the repository root. Build with npm run build.
No Firebase secrets in this project. Production calls only the existing
kindawantu.vercel.app API through a same-origin server function. Keep that
domain under team control. Reviewer provisioning and the school policy
remain on the shared backend. Never use student accounts for moderation.

Only production on main can access the shared backend. All other builds use fictional in-memory cases; the server rejects requests
outside production. Exercise photo load, both decisions, school checks,
sign-out and empty/error states with synthetic identities before cutover.
Do not activate school review without school authorization and approved
record access. Do not collect school screenshots. The existing login is
password-based; enforce MFA before real student use. Keep the student site
unchanged until the moderator project has a reviewed build.

New queue types (such as text moderation) require a separately authorized
backend handler, an explicit gateway route and a dedicated case view.
No text or messages are read by this site.

## Safety staff

Open Safety & help to review a batch. Reservations last 30 minutes. Refresh before retrying a conflict. Changing the topic releases a reservation and invalidates pending decisions. Check the danger warning even when the current topic has changed. Use a different reviewer for appeals and follow up separately on rechecks. Escalation does not contact emergency services.

Resolved shows recent closed cases. History filters search the most recent audit batch. Retention shows the latest scheduled job and pending deletion warnings. A dry run leaves expired records in place. See the [operator handoff](../docs/SETTINGS_HANDOFF.md#maintenance-checks) for limits and recovery.
