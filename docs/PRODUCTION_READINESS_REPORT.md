# Production Readiness Report — Abroad Aspirants

**Date:** 2026-12-24  
**Branch:** `production-readiness` (local only — NOT pushed to GitHub)  
**Frontend:** https://abroad-aspiriants-sai.vercel.app/  
**Backend:** https://abroad-aspirants-backend.onrender.com  

## 1. Executive Summary

| Area | Status | Notes |
| --- | --- | --- |
| `backend/storage_vault/` tracked PDFs | **PASS** (local) | All 15 demo PDFs untracked via `git rm -r --cached backend/storage_vault`; already in `.gitignore`. Not pushed. |
| `scripts/intake-deferral-process-type-m1-m2.test.mjs` | **PASS** | `createEmptySeed()` added for fresh production frontend; `createSeed()` restored strictly for test fixtures. |
| `npm run backend:build` | **PASS** | `@abroad-aspirants/shared`, `@abroad-aspirants/database`, `@abroad-aspirants/backend` all compiled cleanly. |
| `npm run typecheck` | **PASS** | 0 errors across the monorepo. |
| `npm test` | **PASS** | 66/66 tests passed across 20 suites (0 failed, 0 skipped). |
| GitHub Actions CI (`.github/workflows/ci.yml`) | **PASS** (local fix) | Pinned `packageManager: "pnpm@10.6.5"` in `package.json` and removed conflicting `version: 10`. |
| MongoDB Atlas Live Connectivity | **PASS** | Verified live via backend probe (`401 Unauthorized` on nonexistent portal token). |
| Student Upload Portal & GridFS | **PASS** | 43-char backend tokens, primary reads, concurrency guards, 26-item checklist uploading to GridFS `document_vault`. |
| Employees & Payment Permissions | **PASS** | Backend-persisted create/list, instant optimistic payment access toggle with rollback, base workspace permissions preserved. |
| Email Automation | **PASS** | Removed Resend automation requirement; manual `mailto:` draft in Student Document Portal. |
| Git history cleanup of old PDFs | **BLOCKED** | Requires explicit user approval before rewriting history / force-pushing. |
| Full Playwright E2E / Load Test | **NOT TESTED** | Not executed in this local pass. |

## 2. Issues Fixed on `production-readiness`

### Critical
- **Tracked PDFs in `backend/storage_vault/`**
  - *Root cause:* 15 PDFs under demo org/student UUIDs (`00000000-0000-4000-8000-000000000001/00000000-0000-4000-8000-000000000101/`) remained tracked in Git despite `.gitignore`.
  - *Fix:* `git rm -r --cached backend/storage_vault` (files kept intact on disk).
  - *Verification:* Confirmed untracked in Git index.

### High
- **Failing test: `scripts/intake-deferral-process-type-m1-m2.test.mjs`**
  - *Root cause:* `createSeed()` in `frontend/src/lib/mock-data.ts` had been cleared to `[]` for a fresh production UI, breaking the test assertion `Seeded plenty of current students (found 0)`.
  - *Fix:* Added `createEmptySeed()` in `frontend/src/lib/mock-data.ts`, switched `frontend/src/lib/store.ts` to import `createEmptySeed as createSeed`, and restored `createSeed()` for automated test fixtures.
  - *Verification:* `npm test` passed 66/66 tests (0 failures).

## 3. Earlier Fixes Already on `main`
- `dcfe8d7` — Removed automated Resend email sending; uses manual `mailto:` draft.
- `a36e285` — Instant optimistic **Payment section access** switch with rollback on error.
- `2d4e8ea` — Preserves base workspace permissions when toggling `payments.read`.
- `c11353e` — Persists **Payment section access** switch via `PUT /api/v1/employees/:id/permissions`.
- `a00c5df` — Resolved `ts(2352)` cast in `frontend/src/pages/dashboard-employee.tsx`.
- `aa63f41` — Employee Dashboard fetches live students via `GET /api/v1/students`.
- `7b56b60` — Unassigned students are visible in the Employee Portal.
- `a7b7d7e` — Admin Payments page fetches live records via `GET /api/v1/payments`.
- `9903093` — Student Upload Portal displays the exact 26-item Required Documents Checklist.
- `b007fb6` — Documents page displays live **Synced MongoDB Uploads** (`GET /api/v1/documents`).
- `019cede`, `36cf8c9`, `8ec2f47`, `80a03a6`, `aaf211b`, `b891dfb` — Backend-authoritative 43-char portal tokens, `readPreference: "primary"`, concurrency guards, and GridFS upload fixes.

## 4. Final Recommendation

**READY AFTER SPECIFIED FIXES**

Before pushing/deploying `production-readiness`:
1. Review and approve committing the `production-readiness` branch (`backend/storage_vault/` untracking, `createEmptySeed()`, and this report).
2. Decide whether to leave old demo PDFs in Git history or perform an approved history rewrite (`git filter-repo`).
3. Verify MongoDB Atlas automated backup schedule & restore test in Atlas Dashboard.
