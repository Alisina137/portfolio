# Phase 1 Group D — integration and separate development environment

## Local use (default)

A/B/C checkpoints are retained in history and integrated in a local branch. From a clean checkout with Node 24:

```powershell
npm ci
npm run dev
```

The dev launcher binds Next to localhost, starts a persistent isolated local PostgreSQL instance and private local mail/media directories beneath ignored `.portfolio-dev/`. Tests always create a fresh local synthetic database, force local provider mode, and never inherit an approved hosted environment. Create a **local development** owner activation with `npm run owner:local -- activate`; the one-time link is written to a private ignored file, not logged. Use the local owner CLI for the mailbox sink and recovery procedures described in Group B. No real Gmail or public delivery is claimed.

## Hosted development (explicit separate project; optional for normal local use)

The owner approved the separate free development project `aged-sky-24917957`, branch `br-hidden-grass-bg1ah5xn`, database `portfolio_dev`. Its **exact direct** host is `ep-royal-rice-bgjo3f8w.c-9.eu-central-1.aws.neon.tech`. The original portfolio production project remains untouched. The private object bucket is `portfolio-media-private` on the same development branch. The runtime and migrator credentials are separate. No ambient production/database/Gmail credentials are accepted.

Create an ignored private `.env.development.local` using the hosted-development section of `.env.example`, uncomment the required variables and replace placeholders with the authorized **development-only** credentials provided securely. Do not paste passwords into terminal history/chat, publish the file, or use real owner/provider secrets for synthetic verification. Generate a separate random auth secret, store it privately, and maintain it with this development database. Use the exact local origin and port. PostgreSQL URLs require `sslmode=verify-full`; arbitrary query options, alternative endpoints, roles, databases, runtime environments and release approvals are rejected. Configure the exact approved development storage branch, endpoint, region and bucket. Real sender remains unavailable until separately configured; `PORTFOLIO_MAIL_MODE=local` is required. The optional Ollama model is disabled unless explicitly configured.

Privileged provider setup is separate and already applied through the authorized connector: dedicated database/schema owner `portfolio_migrator`, runtime `portfolio_runtime`, neither privileged to create roles/databases/replicate/bypass RLS; runtime has schema USAGE and narrowly granted data operations, no schema CREATE, no immutable ledger/marker/audit/revision/alert-deletion access. Never use the privileged provider admin credential as runtime or migration URI.

When a future additive development migration is approved, run only the dedicated migrator:

```powershell
node --env-file=.env.development.local scripts/migrate.mjs
```

This checks the exact host, role, empty unmarked schema or matching development marker, exclusive migration lock, checksum ledger, and marker. It does not create provider roles or change production. Once migration is verified, launch the development application:

```powershell
node --env-file=.env.development.local scripts/dev.mjs
```

The launcher uses only the runtime role and strips migration credentials from the Next process environment. It refuses a mismatched marker, unsafe role privileges, remote production host, release flag or missing authorized storage configuration. It never silently falls back to a different hosted project. The local-only owner workflow can be used against this explicitly selected development target using `node --env-file=.env.development.local --conditions=react-server --import tsx scripts/owner-local.mjs activate` when the developer intends to bootstrap that development owner; no production activation is authorized.

### Opt-in provider verification from a network-connected machine

After the developer explicitly approves a synthetic private S3 roundtrip, set `PORTFOLIO_HOSTED_DEV_SMOKE_APPROVED=true` only in the private development environment, then run:

```powershell
node --env-file=.env.development.local --conditions=react-server --import tsx scripts/hosted-provider-smoke.mjs
```

The smoke checks the actual direct TLS database marker, dedicated role privileges and ownership; uploads exactly one random synthetic 8×8 WebP to the approved private development bucket; verifies authenticated byte equality, anonymous denial, and deletion of only its generated key via authenticated listing. No owner/profile/content rows are written or read beyond the environment marker/role catalog. It prints only safe evidence, never credentials or raw provider errors. A cleanup error names only the synthetic generated key, which can be removed after authorized inspection. Never run this smoke automatically in CI or on production. Turn the explicit smoke flag off afterward.

Actual hosted development connector evidence (root verification): all five checksum-pinned migrations applied transactionally under the dedicated migrator; 27 portfolio tables, matching development marker, no owner/public profile rows, no public snapshots, publication generation zero. Authenticated runtime read passed; runtime cannot create schema, read migration ledger, write environment marker, edit immutable audit/revisions, or delete alerts, while necessary draft writes and audit inserts are granted. Bucket confirmed **private** by provider metadata. Direct development PostgreSQL DNS from the Dot cloud failed with EAI_AGAIN, including approved scoped retry: direct TLS application connection and actual remote S3 object transfer/anonymous denial are **not verified** by the connector schema evidence. A real network-connected smoke is still required for actual provider acceptance. Local filesystem image roundtrips are not evidence of live Neon transfer. No production database/site change, Code 7, actual Gmail sender acceptance or real owner custody is implied.

## Phase 1 Operations

- Dashboard counts actual draft-only and published-with-working-draft profiles, and open/acknowledged significant incidents. Warm private data follows shared owner scoped cache; failed reads show unavailable, not zero. No artificial consultations/messages/analytics counts.
- Operations redirects to System health; layout remains persistent. Database marker check, private storage read/access probe, local email outbox status and explicitly optional loopback Ollama checks persist safe observations, never raw provider data. Stale/unknown/unavailable/disabled/local-only are distinct. Refresh is bounded (30s minimum provider recheck).
- Significant completed security changes and actual recorded degraded/unavailable provider checks create deduplicated alerts. Acknowledgment via exact fresh MFA marks seen, not resolved; provider resolution requires observed later recovery, exact current version and fresh proof. No fake Gmail notice.
- Activity history filters safe immutable security/content/publication/integration/delivery metadata, outcome, dates and paginated results; guarded exact known-origin routes, no raw contents, secret, token, message or private identity values. Retention/exports/backups/jobs remain later-phase modules; no automatic live collection or release.
- CI checks remain development-only. Both existing required check job names are retained; actual PostgreSQL, type/build, HTTP, authentication browser, public responsive, editorial browser and direct integration checks are executed. Historical lockfile writer is now manual read-only; hosted smoke is manual with explicit Code 7 prerequisite. No automatic live deploy.
