# Phase 3 — Project workbench and public case studies
Development only. This phase adds projects to the rebuilt portfolio; it does not import historical portfolio content or authorize release. The original Render site remains unchanged until explicit Code 7.

## Approved scope (12 parts)
- A1–A3: bilingual project editor, factual development status independent of publication state, exact screenshot-description pairs and gallery with stable identities, verified HTTPS links, eligible project/skill/service relations, private revision previews/history/compare, scoped fresh MFA publication/archive/restore.
- B1–B3: Work anchor and curated cards, larger flagship, compact supporting/mobile swipeable layout, inline search/status/platform/paging, restored filters/scroll on return, dedicated EN/Dari case study, alternating Z desktop and image-first mobile, accessible image gallery/modal/zoom/retry, evidence-linked restrained hero and reduced-motion alternative.
- C1–C3: optional public GitHub metadata lookup, exact reviewed field import into a private draft, manual fallback; validated private image library plus classification/captions and protected references; one flagship and ordered featured/remaining sets with reviewed publication and atomic eligibility withdrawal.
- D1–D3: persistent project management navigation, compact published card snapshot on the same generation as profile and other published sections, directly checked details and current exact media paths, auto-sitemap only for reciprocal eligible case paths after separate release/index approval, integrated owner dashboard drafts and publication history, isolated local and exact-source CI verification.

## Local owner acceptance
Admin: http://localhost:3000/admin. Public: http://localhost:3000/en and /fa. The project workbench is under Projects; create a private draft and fill both languages. The initial database is empty, with no invented projects. If a local owner does not exist, stop the server and privately run `npm run owner:local -- activate`, then start again and use the invitation locally. Existing owner credentials stay unchanged.

Add an approved image in the media library or directly in the project editor. A walkthrough pair needs its own English and Dari description and alt text. Reorder pairs before previewing both languages. Save without publishing; use the exact review and a new authenticator code to publish. Check Work in both languages, direct case permalink, gallery, device-width behavior, back navigation and empty/no-match states. Archive withdraws current public content and image routes, retaining immutable history and referenced assets. Restore copies a selected revision to a new private draft.

Public GitHub import uses only a bounded, unauthenticated canonical public repository metadata endpoint; select exact desired fields, then edit the private draft. No private repositories, write tokens, automatic publishing, or fabricated results. If provider access is unavailable or rate limited, continue manually. Local AI translation is optional and suggestions are explicitly reviewed; manual entry does not require Ollama.

## Database and verification
Additive development migrations `0009_projects.sql` and `0010_project_tools.sql` add records, immutable revisions, current published projections, aliases, asset references and review/curation/import receipts; image classification constraints are widened within transactions. The local launcher migrates an existing isolated local database without replacing owner or content data. Never apply these to the existing historical live project before Code 7.

- `npm run verify` and `npm run smoke:http` (all migrations, isolated restricted PostgreSQL runtime, prior and current regression, build and local HTTP).
- `node scripts/verify-phase3-a-integration.mjs` (actual owner activation/sign-in/MFA and route authorization).
- Existing Phase 1/2 editorial, section and CV suites retained.
- Actual isolated browser scripts `verify-phase3-b-browser.mjs` and `verify-phase3-c-browser.mjs` verify real public and owner flows using temporary synthetic records/media only; earlier browser journeys still run. Two independent browser lanes reuse one reproducible build and aggregate every failure.

Hosted direct development TLS/object-storage smoke and live Gmail delivery remain separately deferred owner/provider gates. Actual public GitHub network access must be available in the running environment; deterministic server tests verify bounded provider responses and safe failures without dependence on external rate limits. No public consultation or verified-contact form until Phase 4.
