# Phase 6 A — functional reconciliation

## Scope and provenance

Approved source: **Portfolio_Stage10_Final_Design_Package_v10.0.zip**, SHA-256 `8c00c688bf3ace0804b5eb94ec9d6383ad157b41ed3b213a43a7096da9a7922e`. Its original Stage 7 exact action rows and Stage 10 trace registers are the source of truth, not invented replacement controls. Run `python scripts/reconcile-phase6-a.py /path/to/Portfolio_Stage10_Final_Design_Package_v10.0.zip` from the repository root. The script checks the exact package hash, register counts and existence of source paths. It writes the machine-readable index in `docs/phase6-a-trace/`.

Prior implementation baseline: commit `d4004e985969e7a10fffe7a45d9636db6b8cc776`, tree `d28b1074913a15f8d00a6f27b7d7d957738ed27c`. Earlier GitHub Checks run 52528626610 (51 tests) and browser acceptance run 52528626716 (15 real suites) are baseline evidence, not evidence of the new tree. Browser scripts use synthetic test records and isolated PostgreSQL; provider and owner activation evidence cannot be inferred.

| Register | Entries |
| --- | ---: |
| Destinations including overlays and state variants | 104 |
| Original action IDs | 1,369 |
| Feature families | 40 |
| Business rules | 53 |
| Acceptance IDs | 430 |
| API capabilities | 37 |
| Conceptual entities | 49 |
| End-to-end design journeys | 15 |

### What the evidence means

* Destination rows distinguish exact filesystem route modules from overlays, in-page sections, dialog and equivalent editors. A blank route module is **not** evidence that a literal approved route exists. Source/handler paths are the relevant code context and tests are prior suite context.
* Action rows retain the original ID, owning part, exact control, source document and digest of the original exact source rule (including trigger, precondition, destination, result, data, boundary and negative state). Page references resolve to source and handler context. Normalized full-label source candidates are discoverability aids; translated text, icons or different wording may not match. Test label candidates are **not** automatically assertions nor proof of every state branch.
* Feature rows resolve to their constituent destination contexts. Rule, acceptance, API, entity and journey rows retain approved IDs, owning part and a digest of the exact register row; the authoritative package contains the full requirement. Their index status is not an independent acceptance result.
* Final regression requires actual observed meaning and behavior, including positive, invalid, disabled, boundary, empty, stale and recovery where applicable. Do not interpret a generated mapping as 1,369 independent executed action/branch passes. Authenticated owner activation and provider-specific behavior remain environment-gated; external mail, storage, scheduled services, live production and owner acceptance were not exercised here.
* Exact UI paths can differ from the Stage 5 concept, e.g. private previews and revision history for non-profile records are editor states rather than universal route modules. A contextual match alone cannot close a missing literal action, route or state.

### Verified source gaps addressed in this group

| Approved behavior | Implementation | Regression (new assertions; pending exact final CI) |
| --- | --- | --- |
| PAGE-004 contextual service consultation and closing booking/contact choices | Public services links with service UUID; booking form verifies published context, drops unavailable context, supports editing | Phase3B publication-backed service → booking |
| PAGE-006 contextual project consultation | Case inquiry booking CTA carries published project UUID; public context is validated independently of URL | Phase3B published case → booking |
| PAGE-007 gallery thumbnails and reset zoom | Keyboard-compatible selected thumbnail buttons; explicit reset; preserve focus/retry | Phase3B gallery thumbnail/reset, existing zoom/error/focus |
| PAGE-013 copy appointment time | Confirmed-only copy of paired local/Kabul time, no private meeting information, success/error feedback | Phase4A confirmed consultation clipboard |
| PAGE-022 clear recovery links | Localized Work and Contact links on unavailable page | Phase3B missing/archived page checks and exact Work/Contact recovery href assertions |

| PAGE-025–032 secure-entry UX controls | Secret toggles, setup key visibility/copy, generic resend, explicit cancel confirmation via existing restricted grant endpoint | Auth browser activation password and factor controls plus non-destructive cancel dismissal; other branches pending |

The trace is deliberately not marked fully passed; exact individual action and branch assertions remain incomplete. No deployment, actual personal data, paid provider action, or release approval is performed by this group.
