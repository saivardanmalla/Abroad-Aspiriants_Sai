# Production Readiness Checklist — Abroad Aspirants

## Security
- [x] `backend/storage_vault/` untracked locally (`git rm -r --cached`) and ignored in `.gitignore`
- [ ] Review & optionally rewrite Git history to purge old demo PDFs (requires approval)
- [x] Helmet, CORS, rate limiting, HMAC CSRF, bcryptjs, JWT, and TOTP 2FA enabled
- [x] Public portal tokens use 43-char opaque tokens hashed with SHA-256 + `readPreference: "primary"`
- [x] Automated Resend email sending removed in favor of manual `mailto:` draft

## Functionality & Tests
- [x] `npm run backend:build` passes
- [x] `npm run typecheck` passes (0 errors)
- [x] `npm test` passes (66/66 tests across 20 suites)
- [x] `scripts/intake-deferral-process-type-m1-m2.test.mjs` fixed without weakening assertions
- [ ] Full Playwright E2E suite run on staging environment
- [ ] Load & performance benchmark executed

## Database, Backups & Monitoring
- [x] Live MongoDB Atlas connectivity verified (`Cluster0 > abroad_aspirants`)
- [ ] Confirm MongoDB Atlas automated backup schedule & test restore
- [ ] Confirm/add `/health` and `/api/v1/health` endpoint on Render backend
- [ ] Configure uptime monitoring & error alerting

## Deployment & Handover
- [x] `vercel.json` rewrites `/api/:path*` to Render backend
- [x] `.github/workflows/ci.yml` pinned via `packageManager: "pnpm@10.6.5"`
- [ ] Commit & push `production-readiness` branch after review
- [ ] Update remaining legacy docs referencing PostgreSQL
