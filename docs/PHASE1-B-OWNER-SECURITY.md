# Portfolio rebuild — Phase 1 Group B secure owner boundary

This implements the owner entry/settings scope (PAGE-023–034 and PAGE-092–104) on
Group A’s isolated foundation. No production access, deployment, live Neon migration,
actual customer email, or old account/content import is performed.

## Development-only private bootstrap

Use Node 24 (minimum supported by this checkout), `npm ci`. Stop any running local
portfolio server before running the local private command (it opens the same isolated
PostgreSQL cluster and closes it after the command):

```powershell
npm run owner:local -- activate YOUR_PRIVATE_OWNER_EMAIL
npm run dev
```

Open the one-time activation URL from the private file named by the local command.
The raw token is only in the URL fragment and is scrubbed when the page opens;
opening the link alone does not activate an account. Complete password and local QR
or manual TOTP setup, store the newly generated recovery codes securely, acknowledge
storage, and then sign in again with password plus a new authenticator code. Codes
are displayed once. Reissue an incomplete invitation via the same private command
only for the originally configured invited identity. There is no website signup.
Never paste an activation link, MFA secret, recovery code, password, or emergency key
in chat, a screenshot, logs, or Git.

The sole owner’s private name/photo are separate from the public editorial profile.
Profile photo input is limited to JPEG/PNG/WebP, bounded in bytes/pixels, re-encoded
to private WebP and stored through the common private object-storage adapter under an isolated owner-avatar prefix (not an editorial/public asset). Database stores only the immutable object key and verified SHA-256; content is served only under current owner authorization. Saving profile and
photo together uses an exact profile version. Removal is staged until explicit save; the previously referenced immutable object is retired only after confirmed DB commit. Unknown commit results do not delete the potential current object.

## Security data and API contracts

- PostgreSQL migration `0002_auth.sql` pins the Better Auth 1.7.32 adapter schema,
  singleton credential identity and unique provider account. Better Auth server
  credential verification (Argon2id, minimum 19 MiB/2/1) is used with registration,
  OAuth, general reset/change/deletion routes disabled and **no raw handler mounted**.
  Its transient password-only session is never accepted by the app; it is removed
  after verification. Only the application’s full, database-backed MFA session grants
  owner access. Existing account records do not bypass staged setup/acknowledgment.
- Password-only challenge (5 min, five attempts) and recovery repair (15 min) have
  restricted HttpOnly cookie scope. Activation/reset/email tokens are purpose-bound,
  high-entropy and HMAC-digested, explicit POST, 30 minutes, newest-only. TOTP is
  6 digits/30 seconds ±1 step using pinned Better Auth OTP utilities with atomic
  monotonic accepted step; AES-GCM secret encryption is purpose-separated; no raw
  provider factor/recovery route bypass. Ten independent 128-bit recovery codes have
  HMAC digests only, atomic one-use consumption and generation rotation. Replacement
  stages a new factor and codes before committing and revoking other access.
- Ordinary session absolute 8h, 30m idle; remembered absolute 7d. Session token digest,
  epoch, MFA owner status, revocation and expiry checked on each protected server
  request; heartbeat GET /api/admin/me does not refresh activity. Elevation rotates
  the session token without sliding the original expiry; five-minute fresh proof is
  exact owner/session/operation/resource/version bound and atomically consumed inside
  domain transactions. Password reset/change, email swap, authenticator/recovery
  change and emergency reset revoke existing sessions. Login, MFA recovery and reset
  never automatically grant full owner session without successful current TOTP.
- `lib/server/owner-auth.ts`: `requireOwner(request?)` returns
  `{userId,email,name,sessionId,sessionScope,avatarPath,epoch,version}` (owner UUID,
  profile version); `requireFreshOwner(request,scope,proof,tx?)` consumes the exact
  proof inside supplied transaction. Mutating handlers enforce A’s strict origin
  guard, fail closed, bound JSON payloads, sanitized responses and no-store.
- `POST /api/admin/reauth` accepts password, TOTP, exact scope. UI uses
  `components/auth/reauth.tsx` `ReauthDialog`. No global unlock. All sensitive
  mutations derive their scope from server identity/version/record. Verified email
  starts with fresh proof for the normalized target, retains old email until the
  independently received link is reviewed by current signed-in owner and a second
  exact link-bound fresh proof succeeds. No link-only mutation, no prefetch action.
- Rolling bounded rate buckets are purpose-separated keyed digests; no raw source-IP
  history. Local source bucket is fixed; production is conservative unless a
  separately verified trusted ingress is configured. Password policy permits long
  passphrases and Unicode (12–128 characters), rejects included common weak examples,
  repeated characters and oversized input. The included weak-password deny-list is
  deliberately small; production release should review an approved larger local
  common/compromised corpus without transmitting private passwords.
- Owner-specific routes are in `app/admin/(secure)` with persistent AdminShell and
  OwnerCacheProvider. Server page code uses `requireOwnerPage()` to safely redirect unauthenticated parallel Next page rendering without leaking protected data. Private entry flows use independent layout and no protected
  shell. No public login links or private RSC/JSON on guest pages. Sign-out confirms
  explicit POST; server invalidation and cache broadcast. Admin and auth API pages
  remain no-store/noindex.

## Local email sink, not Gmail delivery

Owner chose local email testing for Phase 1. `email_outbox` is encrypted with
purpose/record-specific AES-GCM and queued atomically with the relevant domain
transaction. For manual local tests, stop the app and run
`npm run owner:local -- mail`. Files are written privately under the ignored
development mail directory; accepted local delivery is a synthetic receipt, not
external provider acceptance. Restart the app, open the exact link from the local
file, and exercise the appropriate verified state. The queue retains link-purpose
separation, version/expiry and safe payloads for a later approved sender. A real
dedicated Gmail sender, OAuth setup, provider delivery/retry behavior and credentials
remain unconfigured/deferred; no actual mailbox access or sending is claimed.

## Emergency recovery — owner custody (local verification only)

The private `owner:local` CLI is local-development-only, not a web route and not a
production recovery authorization. Independent provider/account ownership review and
explicit recovery approval are mandatory for any real recovery. The CLI requires
private local DB custody plus explicit independent verification and an acknowledged
high-entropy emergency key verifier.

After activation, run `npm run owner:local -- emergency-issue <NEW_PRIVATE_BACKUP_PATH>`.
The separate 16+ character backup passphrase is entered through a hidden interactive
prompt and never placed on a command line. The command stores a one-way key digest,
writes an authenticated AES-GCM/scrypt encrypted offline copy and separately places
the raw key in a protected local private file for owner custody. Move these copies to
independent secure offline storage; remove temporary copies securely afterwards.
Acknowledge actual custody using `npm run owner:local -- emergency-ack` in a private
terminal, entering the key. Do not record any real key in source or UI.

To practice recovery with a synthetic test identity only, stop the app and run
`npm run owner:local -- emergency-restore <ENCRYPTED_BACKUP_PATH>`, independently
verify the local owner, explicitly approve the action at the CLI, and enter the
passphrase. The command preserves owner/profile/content identity, revokes all old
sessions and proofs, resets credentials and generates a fresh restricted activation
link. The old emergency verifier is revoked; after successful setup issue and
acknowledge a new emergency key and offline copy. If both owner-held proof and
independent owner verification are unavailable, do not invent a bypass.

## Verification scope

`npm run typecheck`, `npm run test`, `npm run build`, `npm run smoke:http`.
Tests use a fresh real embedded PostgreSQL database and synthetic owner only. The
auth integration tests exercise direct API authorization, raw Better Auth signup
denial, password-only boundary, activation token replay, mandatory authenticator
setup and once-only recovery storage, TOTP replay, cookie/session rotation, ordinary
and remembered expiry, concurrency, exact proof replay/expiry, session revocation,
private profile re-encoding and stale/invalid atomic writes, staged factor and
recovery-code replacement, restricted recovery, exact verified email change, reset
preserves MFA, local encrypted outbox, emergency restore and sign-out. Test-only
clock shifts exercise TOTP windows and age synthetic database rows; runtime has no
test bypass or mocked production identity. HTTP smoke verifies unauthorized
admin redirect and private endpoint denial on actual production-mode local build.
No production or hosted provider result inferred from these local tests.
