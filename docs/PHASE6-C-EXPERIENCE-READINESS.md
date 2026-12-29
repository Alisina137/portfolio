# Phase 6 Group C — experience, accessibility and environment readiness

## Scope and traceability

P06-C1–C3 are assessed against the owner's approved Stage 10 design package v10.0 (SHA-256 `8c00c688bf3ace0804b5eb94ec9d6383ad157b41ed3b213a43a7096da9a7922e`), its Stage 8 v8.1 revised blue design and the Stage 9 verification/budget constraints. Baseline repository main was `d4004e985969e7a10fffe7a45d9636db6b8cc776` (tree `d28b1074913a15f8d00a6f27b7d7d957738ed27c`). The real synthetic development browser evidence was downloaded and inspected from [exact GitHub main verification 52528626716](https://github.com/Alisina137/portfolio/actions/runs/52528626716), artifact 18147673741, SHA-256 `6b938251c2d6c1710d1d3d99692a815e7d05a62ea529ea010f219e5b683fb593`. It contains 59 entries. This is not evidence of an updated production deployment. No real customer or owner secrets were used.

### C1: Visual and accessibility review

The approved reference visual IDs were compared with the actual browser artifact. Later owner-approved polish and the real application content make the implementation structurally faithful rather than pixel-identical.

| Approved reference | Baseline actual screenshot | Observed comparison |
|---|---|---|
| VIS-7A01 | foundation-en-1440.png | Desktop navigation, hero and main layout hierarchy; actual empty repository content instead of fictional content |
| VIS-7A02 | foundation-en-390.png | Mobile stacking, compact controls and navigation |
| VIS-7A11 | phase3-case-en-desktop.png | Case study layout, alternating image/description visual progression, project navigation |
| VIS-7A12 | phase3-case-fa-mobile.png | Stacked case study and RTL counterpart; structural comparison, not same-language pixel match |
| VIS-7B02 | phase4-book-fa-mobile.png | Mobile RTL consultation step form, persistent public chrome |
| VIS-7C01 | owner-sign-in-1440.png | Compact owner entry panel; refined identity motif and controls |
| VIS-7D01 | owner-dashboard-1440.png | Fixed workspace chrome, dashboard hierarchy and actionable cards |
| VIS-7G09 | phase5-analytics-desktop.png | Analytics panel hierarchy and visible scope/consent controls |
| VIS-7G23 | phase5-export-ready.png | Reviewed data export status and download controls |
| VIS-7G29 | phase5-backups-desktop.png | Encrypted-archive evidence and recovery panel hierarchy |

Actual palette matches Stage 8 revised token values; English Inter Variable and Dari Noto Sans Arabic Variable use self-hosted font assets. Representative contrast calculations on shared light/dark tokens meet 4.5:1 normal text and 3:1 control contrast (see browser evidence for actual computed values). Prior verified browser suites exercised real Chrome at 320/390/768/1440 CSS px, EN/FA RTL, light/dark themes, responsive sign-in/drawer, card clipping and reduced motion, semantic native-select focus, keyboard/Escape gallery operation and hydration diagnostics. This is representative WCAG evidence, not comprehensive conformance certification.

Two defects were corrected in C: the public and admin main landmarks now accept actual skip-link focus (tabindex=-1); a missing public projection now enters a shaped loading state during cold retry while a previously safe projection is retained. The existing editorial browser upload regression now asserts document identity survives validation/upload and the subsequent save. Existing page error/empty distinction and upload security remain unchanged.

### C2: Performance and actual loading behavior

Baseline evidence includes warm Web Work filter/back/forward, scroll/focus restoration and no repeated skeleton (`verify-phase3-b-browser.mjs`), owner scoped cache, sign-out and offline masking (`browser-auth.mjs`), responsive/no-reload upload and profile publication (`verify-editorial-browser.mjs`), UI focus and reduced-motion checks (`verify-phase5-ui-dev.mjs`), and other public and admin workflow suites. The new `scripts/verify-phase6-c-browser.mjs` covers gaps with **actual** Chromium/CDP observations in the production-mode, isolated development build. It measures controlled fresh client/warm server EN/FA homepage (390 CSS px; 150 ms latency, 1.6 Mbps/750 kbps network and 4x CPU throttle), real locally rendered custom font glyphs, laboratory LCP/CLS, sampled Event Timing, initial JS compressed/total/media transfers, warm dashboard route click-to-visible and absence of repeat skeleton, real public stale/offline content, owner offline masking and recovery, representative computed contrast and skip link focus/AX landmarks, 320/640/768/1440 CSS px reflow, ten concurrent guest API reads with three independent owner draft saves and a small owner read sample. Metrics are recorded in `card-layout-evidence/phase6-c-lab.json` with target misses explicitly listed. It does not invent measurements or claim a pass for an unobserved value. Functional assertions (auth, isolation, contrast, focus, cache, reflow, no errors) must pass; performance target deviations are recorded for review. New exact Phase 6 CI results must be inspected before marking browser assertions passed; the local environment's Chromium executable is a nonfunctional shim.

These isolated lab observations are **not** real field p75 Core Web Vitals, deployed cold-start results, representative load testing of the free provider, physical-device testing, 200% browser zoom, Safari/Firefox or actual assistive-software testing. A 640 CSS-px reflow profile is an equivalent-size check only. Real owner device and assistive technology acceptance, production telemetry and any unmet budgets remain separately recorded, rather than simulated.

### C3: Development platform and release separation

Read-only provider inspection (root integration audit) observed the separate free Neon portfolio-development AWS Frankfurt project, PostgreSQL 18, dedicated development branch ready, one idle 0.25 CU compute, 80 tables / 18 migrations, ~11.8 MB physical database / ~36 MB branch logical usage against 1 GB, private `portfolio-media-private` bucket, no deployed functions, zero owners/bookings/contacts and analytics off. The restricted runtime role cannot perform DDL, delete audit records or alter tombstones. The previous Render free Frankfurt service remained on live SHA `70f29d27…` with autoDeploy=no. No hosted mutation, synthetic hosted S3 roundtrip, real mail, live scheduler or production release was performed in this audit. Existing isolated tests are not a substitute for an approval and real provider checks.

| Facility | Development implementation / evidence | Remaining separate external or owner gate |
|---|---|---|
| Neon PostgreSQL | Real isolated local PG restricted roles/ledger and read-only hosted readiness inspection | Actual hosted end-to-end smoke with explicit authorization; production environment and scoped release |
| Private media storage | Local private storage and browser upload/validation; hosted private bucket exists | Approved synthetic hosted authenticated byte roundtrip and anonymous denial per `PHASE1-D-INTEGRATION.md` |
| Mail, scheduled jobs | Local mail sink is the owner's selected testing mode; real isolated queue/verification, retry and reminder semantics | Dedicated Gmail OAuth/sender and recipient setup/test, actual Neon function scheduling/forwarding; no functions deployed |
| Encrypted backup and recovery | Verified local encrypted archive/isolated restore and explicit offline custody procedure per `PHASE5-C-BACKUP.md` | Independent hosted archive, owner offline key/copy custody and verified recovery; no fabricated provider success |
| Ollama/Qwen | Optional suggestions/manual editing/export/import; absence handled safely | Owner installs/configures only if desired; not required for manual development |
| GitHub/Render | Exact baseline CI and auto-deploy off; only read-only provider checks now | GitHub main protection/owner settings gate, owner device/acceptance and explicit Code 7; no production deployment |

The existing local owner activation remains private, synthetic checks remain confined to isolated test databases, and public legal/policy accuracy, real content, real integrations, domain/production activation and deployment all remain separate owner/release gates.
