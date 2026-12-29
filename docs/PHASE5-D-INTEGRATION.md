# Phase 5 — Consent analytics, scoped data exports and operational recovery

Development only. Current production Render service and database remain unchanged until explicit Code 7. Do not activate real mail, external archive, production restore or paid provider upgrades.

## Approved source
Portfolio Stage 10 final specification v10.0, P05 (PAGE-077, 078, 084–088; API-05, 33, 34; AC-P05-A1–D3), Stage 9 technical contract, SDW v14. Phase 4 exact GitHub main baseline 7314a4eee077d01de49d8e761f000a0a2393dfeb; prior 44 automated and 11 browser suites passed.

- A: current bilingual policy + explicit owner activation; scoped short-lived revocable proof; minimized, allowlisted aggregate reports with small-cell suppression, no raw visitor identity, disabled until readiness.
- B: scoped fields/date filters and exact fresh owner MFA review; protected encrypted, expiring export jobs/download; preserve audit and per-record retention; never disclose credentials or raw tokens.
- C: actual daily encrypted backup, verified data/media manifest, independent local archive directory with independent key; stale/failed and quota alerts; isolated recovery only, no replay or resurrection. Actual separate hosted archive/owner-held offline copy requires separate configuration and custody confirmation.
- D: integrate only approved admin destinations, local worker, exact main regressions and one pull.
- UI request: replace thick select focus rings with subtle accessible focus feedback, retain keyboard-visible focus and reduced motion; semantic icons throughout; reproduce user-reported extension-related hydration mutation without suppressing genuine React mismatches.

## Local key/archival custody
The local launcher reuses the current database and generates an independent RSA recovery key pair once and passes only its public key to the runtime. Do not paste key/token contents into logs or chat. Preserve the protected private recovery key file with an encrypted offline owner-controlled copy under independent custody, not in GitHub or public assets. Archive is a separate private local directory; this does NOT certify an independent hosted archive or off-device backup. Restore tests must use a new empty isolated target with synthetic records and cannot overwrite current development/production data.
