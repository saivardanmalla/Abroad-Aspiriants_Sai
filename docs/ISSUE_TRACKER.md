# Issue Tracker — Abroad Aspirants

| ID | Issue | Module | Severity | Evidence | Status | Recommended Fix |
| --- | --- | --- | --- | --- | --- | --- |
| AA-001 | 15 demo PDFs in `backend/storage_vault/` tracked in Git history | Document Storage / Git | HIGH | `git ls-files backend/storage_vault` (15 PDFs under demo UUIDs) | PARTIALLY FIXED | Untracked locally on `production-readiness`; commit/push after review. Rewrite history only with explicit approval. |
| AA-002 | `GET /health` and `GET /api/v1/health` return `404 Not Found` | Backend / Monitoring | MEDIUM | Live probe on `abroad-aspirants-backend.onrender.com` returned `404` | OPEN | Confirm actual health endpoint path or add `/health` and `/api/v1/health` returning DB readiness. |
| AA-003 | MongoDB Atlas backup schedule & restore not verified | Database / Reliability | HIGH | Manual Atlas Dashboard check required | BLOCKED | Enable/confirm automated backups and perform a test restore in MongoDB Atlas. |
| AA-004 | Playwright E2E and load tests not executed against staging | QA / Performance | MEDIUM | No staging E2E run executed in this audit | NOT TESTED | Run Playwright E2E and load tests against an isolated staging database with synthetic data. |
| AA-005 | Legacy docs may still reference PostgreSQL / `DATABASE_URL` | Documentation | LOW | Reported in prior audits | OPEN | Update remaining legacy docs to reflect MongoDB Atlas + GridFS. |
| AA-006 | `scripts/intake-deferral-process-type-m1-m2.test.mjs` failing (`found 0`) | Tests / Seed Data | HIGH | Fixed via `createEmptySeed()` / `createSeed()`; `npm test` 66/66 PASS | FIXED AND VERIFIED | Commit & push `production-readiness` branch. |
| AA-007 | `.github/workflows/ci.yml` duplicate pnpm `version: 10` | CI/CD | MEDIUM | Removed duplicate `version: 10` (`ec3413e`) | FIXED AND VERIFIED | Verify next GitHub Actions run passes end-to-end. |
| AA-008 | Student Upload Portal 13-char local tokens | Documents / Portal | CRITICAL | Fixed in `b891dfb`, `aaf211b`, `80a03a6`, `8ec2f47`, `36cf8c9`, `019cede` | FIXED AND VERIFIED | Always generate fresh 43-char backend tokens. |
| AA-009 | Employees not persisted/listed from MongoDB | Employees / Auth | CRITICAL | Fixed in `d36267c`, `c5938c9` | FIXED AND VERIFIED | None — verified live on backend & frontend. |
| AA-010 | Payment permission toggle wiped base sidebar permissions | Employees / RBAC | HIGH | Fixed in `c11353e`, `2d4e8ea`, `a36e285` | FIXED AND VERIFIED | Keep Admin & Employee in separate browsers (shared cookies across tabs). |
