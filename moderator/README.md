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
