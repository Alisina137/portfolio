# Phase 4 — Consultation, contact and private communications
Development only. No hosted production change, real mail, new paid service, or Code 7 release. Existing published content and local owner credentials remain intact.

## Approved scope (12 parts)
- A1–A3: owner configures 30-minute online/in-person consultations, weekly Kabul availability and dated exceptions, 30-day/24-hour/15-minute/3-per-day adjustable defaults; unverified requests reserve nothing, verified requests compete for one transactionally protected bounded hold; owner approve/decline, guest secure cancellation/alternate management and explicit confirmed swaps. All consultations are free requests, never online payments or client accounts.
- B1–B3: bilingual contact form, verified email and neutral duplicate-safe receipt; private verified-only inbox, search/status/paging, read/unread/awaiting/replied/archive/restore, exact recipient/body/version reviewed reply and safe delivery status. No attachment or private content in public URLs or snapshot.
- C1–C3: encrypted durable outbox, local sink, exact deduplicated events, bounded provider failure, no blind unknown retry, private review and job heartbeat; guarded separately approved development Gmail and Neon-scheduled contract (minutes 7/37), verified privacy requests and individual review/extension/purge with audit tombstones and no bulk private deletion.
- D1–D3: persistent public Book link, contact context from real published projects/services, private route/no-store/no-referrer safeguards, actionable owner counts and audit links, real local worker consuming the same isolated database, actual cross-role acceptance, prior regressions, exact main and one pull.

## Local acceptance (no real messages)
Use npm run dev as before. The local launcher starts the current PostgreSQL once, applies additive migrations, starts Next.js and a local-only communication worker. It does not need a second database or owner CLI to process mail. If the automatic local worker is unavailable, use the private Delivery & jobs screen to process the isolated queue manually. Stop the dev launcher before using an owner activation/recovery CLI to avoid a local database lock.

1. In admin /admin/consultations/availability, enable the modes and choose weekly windows. Default is closed; no invented available hours.
2. Visit /en/book or /fa/book, choose an available slot, enter **synthetic test data only** (for example booking@test.invalid), and submit. It is only queued, not an actual delivered email or confirmed appointment.
3. Check the private local folder .portfolio-dev/development/mail for the generated JSON test message and copy the verification link into the local browser. Only an explicit verify action creates the available temporary hold.
4. Review the pending request in admin, confirm exact booking with a fresh authenticator code, and inspect the new private local status message. Use its scoped management link to request a change or explicitly cancel.
5. Similarly submit a synthetic Contact message from the public homepage and verify from the local sink. Open admin Messages, review the exact reply, confirm identity and process the local queue. The result explicitly distinguishes local sink acceptance from Gmail provider acceptance.
6. Delivery & jobs shows the observed local worker, safe queued/failed/unknown and actual mode. Privacy & retention allows individual reviewed disposition and verified requests; the policy path offers a private-data request.

Keep the local mail folder private and use only test content. Do not paste tokens, local secrets or recovery codes into chat. The development queue files are not public assets.

## Visual refinement
The public portfolio and owner workspace share blue-focused, compact typography, deliberate section/heading hierarchies, meaningful empty and error states, responsive controls, restrained depth and smooth feedback animation. True published project content remains the source of visual case evidence; blank development content is not padded with invented projects or achievements. Honor keyboard focus and prefers-reduced-motion. No full-page loading in ordinary scoped cache navigation.

## Development and release gates
New migrations 0011–0014 add communication, booking/contact and privacy retention records and runtime grants; the launcher upgrades the existing isolated local DB without resetting identity/content.
Actual dedicated Gmail sender OAuth/test recipient and hosted Neon Functions trigger preflight are not configured or claimed verified. Owner chose local email testing; do not send real mail or enable a hosted job without the corresponding approval. See neon-functions/communications/README.md for the separately gated scheduled forwarding contract. Scheduled production stays disabled.
Real guest intake before release requires independently approved accurate bilingual privacy and terms, exact current policy revision, verified sender/job readiness and explicit Code 7. Development acceptance does not constitute legal or live-provider approval. No public consultation or contact request can be published to the old live website merely by pushing main.

## Verification
Full local typecheck, real isolated restricted PostgreSQL regressions, build, HTTP privacy/access test and previous direct integration/browsers retained.
- node --conditions=react-server --import tsx scripts/verify-phase4-cross-role.mjs verifies actual local queue, verified capacity, contact, owner counts and reviewed actions, private meeting, reply and cancellation across domains.
- Phase 4 independent real database/owner integration and browser journeys demonstrate guest/owner boundaries, scope, booking races and data retention; CI exercises both locales/responsive viewports using synthetic local fixtures only.
- Shared control hover and reduced-motion test, screenshot evidence, exact final GitHub main checks before handoff.

### Hourly slot board amendment
New requests use four Kabul start times, 08:00, 09:00, 10:00 and 11:00, each
60 minutes, when the corresponding weekly or date-specific mode is enabled.
The public board shows available, temporarily held and unavailable without
identifying guests. The owner board distinguishes booked, pending and disabled
and edits individual hours for each mode or date. The explicit schedule preset
uses Mon/Sat online only and Thu/Fri both modes, sets a zero buffer and a daily
limit of four in the draft. Review and MFA are still required to save it.
Existing appointments and proposals retain their original 30-minute duration;
migration 0019 permits both 30 and 60 minutes without rewriting records.
A configured buffer still blocks adjacent starts. No production migration or
schedule change is made by ordinary development; use Code 7 for release.
