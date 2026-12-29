# Phase 2 — integrated editorial portfolio
Development only. Production remains on the previous Render release until explicit Code 7.

## Scope and source reconciliation
- A1–A3: skills/categories, experience/education/credentials and services; structured bilingual items, eligible skill links, immutable revision/category membership, keyboard reorder, hidden/archive/restore and reviewed translation.
- B1–B3: approved CV PDF document lifecycle, private media tickets, reviewed direct public contact channels and About/Services/Contact views. No booking or contact form is available until Phase 4.
- C1–C3: optional About subsections order/visibility, fixed English/Dari and blue presentation, current approved branding, metadata, legal policies and disabled analytics; no draft indexing, no future Work or consultation links.
- D1–D3: protected common section endpoints, one database generation for both localized homepage projections, current approved references, scoped admin cache, consolidated drafts/dashboard/history, exact reviewed publication with owner MFA.

See the group-specific design/acceptance records and approved Stage 10 specification. The existing Phase 1 profile and login remain unchanged unless the owner explicitly edits them.

## Local acceptance
Use Node 24 and run `npm ci` then `npm run dev`. The local launcher applies additive migrations on the isolated database. Admin: http://localhost:3000/admin. Public: http://localhost:3000/en and /fa. An existing local Phase 1 owner can continue using their private credentials; a new isolated local database starts empty.

New admin Content tabs: Skills, Experience & Education, Services, CV, Contact details; Website: Homepage layout, Appearance & language, SEO & social, Privacy & terms. Save incomplete working drafts, preview each language, then explicitly review and use an authentic new MFA code to publish. Archive withdraws the exact publication; restore creates an immutable new draft. No real content is seeded.

CV: only an owner-approved, non-interactive PDF using a readable classic cross-reference structure is accepted. Active actions, encryption, embedded content and unsupported structures are rejected; export/print a static PDF if necessary. A separate public contact email is required if email is shown; the private login address is never implicitly exposed.

## Verification (fresh synthetic local database)
- `npm run verify`, `npm run smoke:http`, `node scripts/verify-editorial-integration.mjs`, `npm run check:launch`.
- `node --conditions=react-server --import tsx scripts/verify-section-foundation.mjs`
- `node scripts/verify-phase2-b-integration.mjs`
- CI real browser foundation, owner auth, Phase1 editorial, Phase2 A, B and C scripts, with exact head/main status. These run only against isolated local test databases, not hosted data.

Hosted-development connection/transfer smoke and actual Gmail delivery remain separate gates previously deferred by the owner. The approved development Neon schema is additive only (0006–0008); never run these against the historical production project. Code 7 is the separate live release decision, and production indexing stays fail-closed until independent verified origin and indexing approval.
