# Portfolio — Render deployment transition (SDW v10)

## Target

- Repository: `https://github.com/Alisina137/portfolio`, branch `main`.
- Render workspace: `tea-csp8uljgbbvc73cf5b00`.
- Web service: `alisina-portfolio` (`srv-dcfcc0a9lscs738frk70`).
- Dashboard: https://dashboard.render.com/web/srv-dcfcc0a9lscs738frk70
- Review URL: https://alisina-portfolio.onrender.com
- Region: Frankfurt; service plan: free; runtime: Node.js 24.
- Build: `npm ci && npm run build`.
- Start: `npm run start` (Next.js SSR, with API routes and App Router).
- Source revisions: follow `main` with auto-deploy enabled.
- Root directory: repository root; no build output directory is served statically.

A Render **Web Service** is needed because this Next.js application includes SSR, middleware/proxy and private API handlers. A static-site export would break features. No separate Render backend, Neon database, Android app or EAS Update is needed for this web-only portfolio.

## Runtime settings

`NODE_VERSION=24`, `NEXT_PUBLIC_SITE_URL=https://alisina-portfolio.onrender.com`,
`PORTFOLIO_LAUNCH_APPROVED=false`, `PORTFOLIO_STUDIO_ENABLED=false`,
`PORTFOLIO_CONTACT_ENABLED=false`, `PORTFOLIO_LOCALE_PREVIEW=false`.

These settings preserve the deliberately noindex preview. Direct email, résumé, GitHub OAuth owner Studio, mail provider, Turnstile and translations remain disabled/unapproved until the separate genuine owner sign-offs and provider settings. Do not set secret values in Git or public variables.

## Build remediation

The initial Render service deploy `dep-dcfcc129lscs738frmbg` failed because the repository did not contain a `package-lock.json` although the Render build correctly used `npm ci`. The one-shot `.github/workflows/lockfile-bootstrap.yml` is intended to generate and commit a real npm lockfile through trusted GitHub Actions, where npm registry access is available. Follow its result and confirm the lockfile and Render deploy succeed. Do not replace `npm ci` with unpinned `npm install` for ongoing deploys.

## Review and rollback

After each source update: await GitHub checks, verify the Render deployment is **live**, confirm deployed commit, and run read-only checks against the actual HTTPS origin:
```powershell
npm run smoke:deployed -- --url=https://alisina-portfolio.onrender.com --mode=preview
```
Visit `/`, `/projects`, `/availability`, `/contact`, a published project case, an invalid route returning 404, `/robots.txt` and `/sitemap.xml`. Check responsive navigation and theme. The free plan can sleep when idle; allow for a cold start during manual preview.

**Preserve Netlify** (`https://ali137-portfolio.netlify.app`) without changing DNS, custom domains, or deleting the old site during migration. This is a reversible preview transition, not approval to turn on search indexing or to remove Netlify. If Render fails, inspect deploy logs and fix the build; keep Netlify as a working fallback. Any future paid plan requires separate authorization.
