# Abroad Aspirants — Architecture Restructuring Report

## 1. Executive Summary

The **Abroad Aspirants — Student Operations Platform** repository has been restructured into a modular, industry-standard pnpm monorepo with clear separation between frontend features, backend HTTP/controller/service/repository layers, PostgreSQL database migrations/schemas, shared contracts, cross-application tests, and documentation.

A safe git recovery checkpoint (`backup/pre-restructure`) was created prior to any file moves or removals.

---

## 2. Previous vs. Final Project Structure

### Previous Structure

- Active React + TanStack Start frontend lived at root `src/` alongside an empty placeholder `frontend/`.
- Legacy duplicate backend existed under `apps/server/` (with `backend/src/tests/security.test.ts` still referencing `apps/server/src/db/schema.sql`).
- Backend routes in `backend/src/routes/` combined HTTP request parsing directly with service calls.
- No top-level `tests/` directory existed for cross-application verification.

### Final Structure

```text
Abroad-Aspiriants_Sai-main/
├── frontend/
│   ├── src/
│   │   ├── features/           # Feature-based barrels (auth, students, applications, documents, payments, leads, universities)
│   │   ├── routes/             # TanStack Router file-based routes (/admin/*, /employee/*, /login, /unauthorized, /student-upload/$token)
│   │   ├── pages/              # Page modules
│   │   ├── components/         # Reusable UI primitives, layouts, dialogs, drawers & guards
│   │   └── lib/                # Auth/RBAC, backend-sync, eligibility engine, PDF/ZIP/QR utilities, types
│   ├── package.json
│   └── tsconfig.json
├── backend/
│   ├── src/
│   │   ├── config/             # Zod-validated environment config
│   │   ├── controllers/        # HTTP request/response controllers (student.controller.ts)
│   │   ├── middleware/         # Auth, RBAC, IDOR, CSRF, rate-limit, error handler
│   │   ├── routes/             # Express 5 route definitions
│   │   ├── services/           # Business logic
│   │   ├── repositories/       # PostgreSQL / PGLite query layer
│   │   ├── validators/         # Zod request schemas
│   │   └── tests/              # Vitest + Supertest security & rate-limit suites
│   ├── Dockerfile
│   └── package.json
├── database/
│   ├── migrations/             # 001_extensions .. 004_row_level_security
│   ├── scripts/                # migrate.ts, rollback.ts, seed.ts
│   ├── schema.sql              # Consolidated SQL schema fixture
│   └── package.json
├── packages/
│   └── shared/                 # Shared enums, 35 RBAC permissions & Zod contracts
├── tests/
│   └── architecture-smoke.test.mjs  # Cross-application monorepo structure tests
├── scripts/                    # Unified start-all.mjs, migrate.mjs, check-auth-invariant & regression tests
├── docs/                       # Technical, security, API, database, deployment & restructuring docs
└── .github/workflows/ci.yml    # CI/CD automation
```

---

## 3. Files Moved, Added & Consolidated

- **Consolidated & Removed**: `apps/server/` (legacy duplicate Express backend) removed after migrating its schema fixture to `database/schema.sql` and updating `backend/src/tests/security.test.ts`.
- **Moved**: `src/` → `frontend/src/`.
- **Added**:
  - `frontend/src/features/{auth,students,applications,documents,payments,leads,universities}/index.ts`
  - `backend/src/controllers/student.controller.ts`
  - `tests/architecture-smoke.test.mjs`
  - `docs/RESTRUCTURING_REPORT.md`
- **Modified**:
  - `tsconfig.json` (`@/*` → `./frontend/src/*`, `include: ["frontend/src", "server"]`)
  - `vite.config.ts` (`tanstackStart({ srcDirectory: "frontend/src" })`, `warmup.clientFiles`, `/frontend/src/lib/...` SSR module paths)
  - `package.json` (updated `test` script paths for `tests/` and `frontend/src/`)
  - `scripts/*.test.mjs` (updated `../src/` references to `../frontend/src/`)
  - `frontend/src/lib/db.ts` and `frontend/src/lib/auth/client.ts` (updated relative `scripts/` imports)
  - `backend/src/routes/students.routes.ts` (delegates to `student.controller.ts`)

---

## 4. Running & Deploying

```powershell
cd c:\Users\malla\Downloads\Abroad-Aspiriants_Sai-main\Abroad-Aspiriants_Sai-main
pnpm install
npm run db:migrate
npm run db:seed:dev
npm start
```

- **Frontend**: `http://localhost:8080`
- **Backend**: `http://localhost:8000` (`/api/health`, `/api/ready`, `/api/v1/*`)
- **Docker**: `docker compose up --build` (uses `postgres:16-alpine` + `backend/Dockerfile`)
