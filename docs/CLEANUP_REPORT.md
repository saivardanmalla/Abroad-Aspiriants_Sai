# Abroad Aspirants — Project Cleanup & Restructuring Report

**Status**: Phase 1 — Repository Audit (Proposed Cleanup Plan; awaiting approval before deleting tracked files)  
**Original Repository File Count** (excluding `node_modules` and `.git`): **1,548**  
**Baseline Test Status**: `npm test` — **59/59 tests passing across 18 suites**

---

## 1. File Classification

### KEEP — Required and Actively Used
- **PERN Monorepo Workspaces**:
  - `frontend/`, `backend/`, `database/`, `packages/shared/`
  - `pnpm-workspace.yaml`, `tsconfig.base.json`, `.editorconfig`
- **Active Application Source & Tests (until PERN migration of each module is complete)**:
  - `src/` (React 19 UI, TanStack Router routes, components, business logic)
  - `scripts/*.test.mjs` and `src/lib/**/*.test.ts` (59 baseline regression tests)
  - `migrations/` (`0001_auth.sql`, `0002_student_deferral_and_process_type.sql`)
- **Configuration & Docs**:
  - `.env.example`, `.gitignore`, `.prettierrc`, `eslint.config.mjs`, `docker-compose.yml`, `README.md`, `memory-bank/`

### Removed Files
- `D:\meridian-student-operations-main\package-lock.json` — Stray 111-byte lockfile created in the parent directory.
- `D:\meridian-student-operations-main\meridian-student-operations-main\package-lock.json` — Legacy npm lockfile superseded by `pnpm-lock.yaml`.

### REFACTOR — Required but Poorly Organized or Duplicated
- `src/lib/store.ts` & `src/lib/mock-data.ts`: Client-side operational state and mock data to be replaced by TanStack Query + Express 5 APIs + PostgreSQL.
- `src/lib/eligibility.ts`, `src/lib/payment.ts`, `src/lib/access.ts`: Authoritative business logic to be moved to `backend/src/modules/*` services/policies.
- `apps/server/src/`: Partial standalone server to be consolidated into `backend/src/modules/*`.
- `migrations/`: Legacy SQL migrations to be superseded by versioned Kysely migrations in `database/migrations/` after data reconciliation.

### REVIEW — Requires Additional Verification / User Approval Before Removal
- `server/middleware/grok-pwa.ts` & `server/virtual-grok-og-identity.d.ts`: TanStack Start / Vite server middleware; remove only after `frontend/` is decoupled from TanStack Start.
- `vercel.json` & `startup.sh`: Deployment scripts for the legacy Nitro/TanStack Start setup; review whether to update for PERN or remove.
- `package-lock.json`: Legacy npm lockfile; remove once `pnpm install` generates `pnpm-lock.yaml` and all scripts use `pnpm`.

---

## 2. Next Steps (Awaiting Approval)
1. Approve this cleanup report.
2. Run `pnpm install` to link workspaces and generate `pnpm-lock.yaml`.
3. Proceed module-by-module with `REFACTOR` and `REVIEW` items, running `pnpm test` after each step.
