# kinda.

kinda. is a mobile-first app concept for helping Allen High students discover
compatible people through shared interests. The intended audience is students
ages 14–18. Safety, privacy, and school-community eligibility are release
requirements—not features to defer until after launch.

## Current status

**Prelaunch. Sign-up is closed.** Production serves an installable Progressive
Web App shell and does not accept accounts or student information. There are no
live profiles, matching, or messaging services.

The interactive Daily Seven experience and enrollment lab use fictional data
and are included only in protected preview builds. A passing demo is not
evidence that the app is ready for real student use.

## Development

Requires Node.js 24 or later.

```sh
npm install
npm test
npm run build
```

`npm run build` creates the closed production app shell in `dist/`. To build the
fictional preview experience locally:

```sh
VERCEL_ENV=preview node scripts/build.mjs
python3 -m http.server 8080 --bind 127.0.0.1 -d dist
```

Open `http://127.0.0.1:8080/` for the preview and
`http://127.0.0.1:8080/lab.html` for the synthetic enrollment lab. Never expose
the preview build as production.

## Backend foundation

The backend follows the server-only Firebase Admin approach used by
[`FLVSCODER1/linkup-app-v1`](https://github.com/FLVSCODER1/linkup-app-v1), but
kinda. remains an interest-based dating product rather than LinkUp's school
events product.

The current Firebase foundation includes a closed-by-default Vercel profile
endpoint, verified Firebase token checks, the exact
`student.allenisd.org` email-domain check, server-side eligibility gating,
draft-only profile storage, Firestore transaction rate limits, and deny-all
client Firestore rules. It does **not** yet include a Persona integration,
sign-up flow, profile review, public discovery, matching, chat, reporting, or
account deletion. `KINDA_BACKEND_ENABLED` must remain false until those
requirements are addressed.

See [`docs/BACKEND.md`](docs/BACKEND.md) for the Firebase configuration and
eligibility record contract. Do not commit credentials; use separate Firebase
projects and service accounts for preview and production.

## Release readiness

Before any live student access, the project still needs a verified Persona
integration for ages 14–18, a reviewed approach to account eligibility and
revocation, production storage and recovery testing, profile review and
moderation operations, account erasure, privacy and legal review, and rehearsed
incident response.

The release gate and outstanding evidence are tracked in
[`docs/RELEASE_READINESS.md`](docs/RELEASE_READINESS.md) and
[`docs/MASTER_PLAN.md`](docs/MASTER_PLAN.md). Keep sign-up closed until every
required gate has a named owner and verified evidence.

## Project layout

- `public/` — mobile PWA and preview demo assets
- `api/` — Vercel API functions
- `server/` — server-only account and provider logic
- `src/` — shared policy modules
- `test/` — synthetic policy, build, and backend tests
- `docs/` — product plan, provider/session contracts, and release gates
