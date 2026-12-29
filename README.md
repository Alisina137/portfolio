# Alisina Sarwari — portfolio rebuild

A bilingual (English/Dari), private-owner-managed Next.js portfolio. Development-only: owner-managed bilingual content and case studies; MFA-protected admin; consultation and contact verification; private media; consent-based aggregate analytics; scoped exports; local encrypted backup and isolated recovery. It is not a production release. Existing v1 source is retained under `legacy-v1/`; old content is not imported.

## Run locally

1. Install Node.js 24 and npm.
2. Run `npm ci` once.
3. Run `npm run dev`. Public website: http://localhost:3000/en; admin: http://localhost:3000/admin.

The development launcher creates an isolated PostgreSQL database, applies migrations and starts the application. It stores generated development-only credentials and private media under ignored `.portfolio-dev/`. A newly created database starts empty intentionally. Existing local data is preserved by additive migrations. For the development owner's initial private activation, stop the running local server first, run `npm run owner:local -- activate`, follow the private terminal prompts, and restart `npm run dev`. The link is written to a private file; never share the link, password, authenticator secret or recovery codes. See [owner security](docs/PHASE1-B-OWNER-SECURITY.md).

To preview a built local application, `npm run build` then `npm run start`.

The separately approved hosted development project is optional. Follow the [integration and hosted development runbook](docs/PHASE1-D-INTEGRATION.md) for exact guarded configuration, migration-only access and the opt-in real provider smoke. Never use existing production credentials.

## Verify locally

```sh
npm run verify
npm run smoke:http
node scripts/verify-editorial-integration.mjs
npm run check:launch
```

Browser acceptance runs on a built local app with a dedicated Chromium runtime. All automated tests use isolated synthetic data and local email/media adapters unless the distinct hosted provider smoke is explicitly enabled. The new site remains noindex; production actions require separate, explicit Code 7 approval and release/recovery gates. No automatic deployment is performed.

- [Development foundation](docs/PHASE1-A-FOUNDATION.md)
- [Owner security and recovery](docs/PHASE1-B-OWNER-SECURITY.md)
- [Editorial and private media](docs/PHASE1-C-EDITORIAL.md)
- [Integration and guarded hosted development](docs/PHASE1-D-INTEGRATION.md)
- [Phase 2 integrated editorial portfolio](docs/PHASE2-D-INTEGRATION.md)

- [Phase 3 portfolio and case studies](docs/PHASE3-D-INTEGRATION.md)
- [Phase 4 consultation, contact and communications](docs/PHASE4-D-INTEGRATION.md)
- [Phase 5 analytics, export and recovery](docs/PHASE5-D-INTEGRATION.md)
- [Phase 6 local acceptance and gated release checklist](docs/PHASE6-D-RELEASE-READINESS.md)
