# kinda.

kinda. is a mobile-first app concept for helping Allen High students discover
compatible people through shared interests. The intended audience is students
ages 14–18. Safety, privacy, and school-community eligibility are release
requirements—not features to defer until after launch.

## Current status

**Prelaunch.** Production serves an account-enabled Progressive Web App shell.
There are no live profiles, matching, or messaging services.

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

`npm run build` creates the production account shell in `dist/`. To build the
fictional preview experience locally:

```sh
VERCEL_ENV=preview node scripts/build.mjs
python3 -m http.server 8080 --bind 127.0.0.1 -d dist
```

Open `http://127.0.0.1:8080/` for the preview and
`http://127.0.0.1:8080/lab.html` for the synthetic enrollment lab. Never expose
the preview build as production.

## Backend foundation

The Firebase backend supports account creation, verified sign-in, and private
profile-draft setup. Configure
`FIREBASE_WEB_API_KEY`, `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, and
`FIREBASE_PRIVATE_KEY`. See [Firebase setup](docs/BACKEND.md#firebase-setup).
Do not commit credentials. Preview and production currently share one Firebase
project and therefore share its accounts and data.

## Release readiness

Before any live student access, the project still needs a reviewed approach to account eligibility and
revocation, production storage and recovery testing, profile review and
moderation operations, account erasure, privacy and legal review, and rehearsed
incident response.

The release gate and outstanding evidence are tracked in
[`docs/RELEASE_READINESS.md`](docs/RELEASE_READINESS.md) and
[`docs/MASTER_PLAN.md`](docs/MASTER_PLAN.md). Real student access remains limited until every
required gate has a named owner and verified evidence.

## Project layout

- `public/` — mobile PWA and preview demo assets
- `api/` — Vercel API functions
- `server/` — server-only account and provider logic
- `src/` — shared policy modules
- `test/` — synthetic policy, build, and backend tests
- `docs/` — product plan, provider/session contracts, and release gates
