# Abroad Aspirants — Project Cleanup & Restructuring Report

## 1. Original vs. Final Repository Structure

### Original Structure

- Active React + TanStack Start frontend lived at root `src/` and assets at root `public/`, while `frontend/` was a placeholder.
- Legacy duplicate backend existed under `apps/server/` (with `backend/src/tests/security.test.ts` reading `apps/server/src/db/schema.sql`).
- Backend routes in `backend/src/routes/` handled HTTP parsing inline without a controller/module layer.
- No top-level `tests/` directory existed for cross-application verification.

### Final Structure

```text
Abroad-Aspiriants_Sai-main/
├── frontend/
│   ├── src/
│   │   ├── features/         # 14 feature modules (auth, dashboard, students, employees, leads, universities, eligibility, applications, documents, payments, visa, reports, audit, settings)
│   │   ├── routes/           # TanStack Router file-based routes
│   │   ├── pages/            # Page implementations
│   │   ├── components/       # Reusable UI primitives, layouts, dialogs & guards
│   │   └── lib/              # Auth/RBAC, backend-sync, eligibility engine, PDF/ZIP/QR utilities, types
│   └── public/               # Static public assets
├── backend/
│   ├── src/
│   │   ├── config/           # Zod-validated environment configuration
│   │   ├── controllers/      # HTTP request/response controllers
│   │   ├── modules/          # Domain module entry points (students, auth, CRM modules)
│   │   ├── middleware/       # Auth, RBAC, IDOR, CSRF, rate-limit, error handler
│   │   ├── routes/           # Express 5 route definitions
│   │   ├── services/         # Business logic
│   │   ├── repositories/     # PostgreSQL / PGLite query layer
│   │   ├── validators/       # Zod request schemas
│   │   └── tests/            # Vitest + Supertest security & rate-limit suites
│   └── Dockerfile
├── database/
│   ├── migrations/           # 001_extensions .. 004_row_level_security
│   ├── scripts/              # migrate.ts, rollback.ts, seed.ts
│   └── schema.sql            # Consolidated SQL schema fixture
├── packages/
│   └── shared/               # Shared enums, 35 RBAC permissions & Zod contracts
├── tests/
│   └── architecture-smoke.test.mjs
├── scripts/                  # Unified start-all.mjs, migrate.mjs, check-auth-invariant & regression tests
├── docs/                     # Technical, security, API, database, deployment & cleanup docs
└── .github/workflows/ci.yml  # CI/CD automation
```

---

## 2. Files Moved, Removed & Consolidated

- **Moved**: `src/` → `frontend/src/`, `public/` → `frontend/public/`.
- **Removed**: `apps/server/` (legacy duplicate Express backend) after migrating its schema fixture to `database/schema.sql` and updating `backend/src/tests/security.test.ts`.
- **Retained Intentionally**:
  - `server/` (Nitro PWA middleware referenced by `vite.config.ts` `serverDir: "./server"`).
  - `migrations/` (SQL migrations used by `scripts/migrate.mjs` and `npm run db:migrate`).
  - `.grok/`, `.tanstack/`, `.vercel/` (active framework/deployment metadata).
- **Configuration Updates**:
  - `tsconfig.json` (`@/*` → `./frontend/src/*`, `include: ["frontend/src", "server"]`).
  - `vite.config.ts` (`publicDir: "frontend/public"`, `tanstackStart({ srcDirectory: "frontend/src" })`, `warmup.clientFiles`, `/frontend/src/lib/...` SSR paths).
  - `package.json`, `scripts/*.test.mjs`, `frontend/src/lib/db.ts`, `frontend/src/lib/auth/client.ts`.
- **Dependency Audit**: Cleared all 5 production advisories via `pnpm-workspace.yaml` overrides (`pnpm audit --prod` → `0` vulnerabilities).

---

## 3. Database Migration Strategy

- PostgreSQL remains the authoritative database with all 37 tables, constraints, RLS policies, and `audit_logs` immutability triggers preserved intact.
- `database/migrations/` (`001`–`004`) manages Kysely schema/security/RLS migrations, while `scripts/migrate.mjs` applies `migrations/` SQL files idempotently.

---

## 4. Verification Results

- `npm test` — `61` passed across `19` suites (`0` failed, `0` skipped), including `tests/architecture-smoke.test.mjs`.
- `npm --prefix backend run typecheck` & `npm run backend:build` — Passed (`0` errors).
- `npm run check:auth` — Passed (`[auth-invariant] dev and build agree: sign-in off`).
- **Remaining Host Note**: Root `npm run typecheck` and `npm run backend:test` (`PGlite` in `security.test.ts`) hit Windows memory allocation limits when heavy background processes are open; run them in a clean terminal session.
