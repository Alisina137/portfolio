# Portfolio production preparation — before Code 7
This is an operator checklist, not launch approval. The old Render deploy remains live. The new empty, dedicated production Postgres project and separate private backup archive are provisioned; scoped production storage and restricted runtime credentials are staged in Render with **Save only**. No schema, content, jobs, or mail are enabled before Code 7.

## Owner actions before Code 7
- Keep Render auto-deploy off. In GitHub Settings → Branches require pull requests, the **Portfolio verification gate**, **Portfolio Windows startup gate**, and **Portfolio browser acceptance gate**, and block force pushes/deletions. Sole owner need not require another reviewer. Verify actual branch protection.
- Create/use a dedicated portfolio Gmail account, not the owner login email. Configure Google Cloud Gmail API OAuth client and refresh token with the minimum gmail.send scope, publish/authorize the OAuth app appropriately for account and token lifetime. Never send credentials in chat or commit them. Configure Gmail OAuth values directly into Render Save only. An exact approved test recipient and real provider acceptance/inbox confirmation are separate prerequisites; local sink success does not prove real email.
- On your PC from the repository, generate the independent encrypted production archive key and runtime authentication secret with a private passphrase. The private key and encrypted auth-secret copy are offline owner custody. Only the public encryption PEM and runtime secret go to server configuration. Do not reuse development keys.
- Keep local content safe: stop dev, create the encrypted release-content bundle. It includes editorial/project revisions, exact EN/Dari reviewed public projections, availability settings, and validated media only; no auth accounts/sessions/recovery codes, analytics, guest messages/bookings or delivery tokens. Verify reported SHA-256 and keep bundle private. Production import requires a pristine target and explicit Code 7.
- Approve the exact current bilingual privacy and terms revision before enabling guest intake. Do not enable consent analytics unless separately approved. No real test mail before the owner authorizes the recipient.
- The 30-day backup target does not shorten retention to fit free quotas. Keep weekly encrypted offline copies independently; hosted integrity and isolated restore evidence are separate.

## Gmail provider setup
Use the dedicated sender’s Google Cloud console: create/select a project, enable Gmail API, configure OAuth consent, create a Desktop client, download its JSON privately. Use an appropriate published/personal OAuth app configuration; external Testing refresh tokens with gmail.send may expire in seven days.

On the owner PC: `node scripts/gmail-production-oauth.mjs "PATH_TO_DESKTOP_CLIENT_JSON" "YOUR_DEDICATED_GMAIL"`. Open the one-time local consent link, select only the dedicated sender, and verify identity. The private env file is ignored by Git. Copy its four values to Render Environment using Save only.

After the owner explicitly approves a test recipient, set `PORTFOLIO_GMAIL_SMOKE_APPROVED=true` and `PORTFOLIO_GMAIL_TEST_RECIPIENT` in the private local session; run `node --env-file=.portfolio-dev/production-owner/gmail-production.env --conditions=react-server --import tsx scripts/gmail-production-smoke.mjs --send-approved-test <approved-recipient>`. This sends only one fixed synthetic message; no production release, guest data or database change. Confirm actual inbox receipt.

## Local preparation commands
After a verified pull, stop dev if running. In PowerShell, enter a distinct 16+ character passphrase privately; never paste it into chat.
```powershell
$pass = Read-Host "Archive passphrase (16+ characters)" -AsSecureString
$plain = [System.Net.NetworkCredential]::new("", $pass).Password
$plain | node scripts/owner-production.mjs keys
Remove-Variable plain,pass
```
Copy the encrypted private key and encrypted auth-secret file to owner-controlled offline storage. In Render Environment, save only PORTFOLIO_BACKUP_PUBLIC_KEY (whole public PEM) and PORTFOLIO_AUTH_SECRET (private generated auth secret). Never put the private PEM or passphrase on Render. Confirm offline key custody before deleting your working plaintext auth-secret copy.
```powershell
node --conditions=react-server --import tsx scripts/release-content.mjs export
```
Retain the bundle path and manifest checksum. If content is later changed, export a fresh reviewed bundle.

## Code 7 only: launch order
1. Verify exact approved main SHA and workflows; confirm old deployment rollback reference, free capacity, dedicated target identity, role permissions. Keep automatic deploy off.
2. Obtain the migration credential privately from Neon, never put it in the Render runtime. The pinned host and database must match the separate production project, direct verify-full TLS; runtime URL is restricted portfolio_runtime. Set private environment for offline operator actions (production runtime, release approved, migration approved and exact targets). Execute `node scripts/migrate.mjs --code7` only on explicit Code 7; verify the ledger and runtime grants.
3. Use `node --conditions=react-server --import tsx scripts/release-content.mjs import --code7 <bundle-dir> <manifest-sha256>` with PORTFOLIO_CODE7_CONTENT_APPROVED=true and the private key passphrase on stdin, exact production media credentials and production mode. It refuses nonempty targets and validates each encrypted object and exact reviewed manifest. Do not copy local database directory or use development credentials.
4. Private owner activation: `node --conditions=react-server --import tsx scripts/owner-production.mjs activate --code7 <owner-email>` with PORTFOLIO_CODE7_OWNER_APPROVED=true. It writes a private, time-limited activation link to the ignored owner directory. User enrolls mandatory authenticator and stores recovery codes offline. Issue and acknowledge encrypted emergency recovery with the same private operator command family, never a web-admin recovery bypass.
5. Configure exact production HTTPS origin, PORTFOLIO_RUNTIME_ENV=production, PORTFOLIO_RELEASE_APPROVED=true, PORTFOLIO_MEDIA_MODE=neon, PORTFOLIO_MAIL_MODE=gmail-prod, PORTFOLIO_GMAIL_PROD_APPROVED=true only after owner/provider approval. Production scheduled jobs and remote backups require additional explicit PORTFOLIO_NEON_JOBS_PROD_APPROVED and PORTFOLIO_BACKUP_PROD_APPROVED flags. Configure a new branch-scoped job secret in both Render and Neon Function, using only the production branch, exact HTTPS origin and prod trigger. Keep PORTFOLIO_GUEST_INTAKE_APPROVED=false until exact reviewed policy revision and actual Gmail acceptance; then set the separate intake approval and revision.
6. Deploy exact approved SHA, validate actual public EN/FA read and media, admin sign-in and MFA, owner content counts/checksum, HTTPS/cookie/security, email with approved recipient and scheduler authenticity, initial encrypted backup, isolated recovery and rollback. A failed gate stops release; never overwrite or restore into the live production database.
7. After a verified first hosted backup, run `node --conditions=react-server --import tsx scripts/verify-production-backup.mjs --isolated-code7 <backup-id>` with PORTFOLIO_CODE7_RESTORE_VERIFY_APPROVED=true, private prod runtime config and encrypted private key passphrase via stdin. It restores only a new disposable local test cluster, records verified evidence and destroys that test cluster. No production restore. Weekly download the encrypted archive objects & receipts to separate offline owner storage and reconcile the latest tombstones independently.

Provider status, owner custody and exact live verification must be recorded from actual evidence, not marked automatically. On any error preserve the local source, existing live deployment, and verified encrypted backups.

## Hosted HTTP evidence (Code 7 only)
The rebuilt app uses localized `/en` and `/fa` home and case-study routes, not the legacy unlocalized project/about paths. Independently verify Render's exact live commit against approved main, then dispatch `Portfolio Render hosted HTTP smoke` on main with `code7_confirmed=true` and `reviewed_sha` equal to that commit. Check real health, localized pages and published snapshot/CV/media, guest admin denial, real 404 for unsupported routes, and missing case-study denial. Set `allow_empty_work=true` only if the owner confirms no published cases yet; otherwise missing Work fails. The same HTTP assertions run against isolated built fixtures with real case studies and PDF. This smoke is for direct-link-only release: indexing stays disabled until separately approved and the header/metadata/sitemap policy reconciled. A workflow manual approval is not a deploy action; no live mutations occur in the smoke.
