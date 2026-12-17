# Abroad Aspirants — Student Operations Platform Documentation

## 1. Project Description

**Abroad Aspirants — Student Operations Platform** is a full-stack international education consultancy CRM and student operations workspace. It is built to manage the end-to-end study-abroad journey from initial student inquiry and counseling through university eligibility assessment, shortlisting, document collection, multi-stage applications, fee/installment tracking, and visa/pre-departure milestones across **22 destination countries**.

The platform separates responsibilities across three access tiers:

1. **Administrators (`admin`)**: Organization-wide operational control, counselor management, granular employee permissions, payment oversight, audit logging, reports/exports, and system settings.
2. **Employees / Counselors (`employee`)**: Scoped workspace showing only assigned students, leads, applications, document reviews, eligibility evaluations, and authorized payment records.
3. **Students (Tokenized Upload Portal)**: Passwordless, time-limited, SHA-256 hashed upload link (`/student-upload/:token`) allowing students to view requested categories and upload required documents without accessing internal CRM data.

---

## 2. Core Features

### 2.1 Authentication, Sessions & Account Security

- **PostgreSQL-Backed Authentication**: Email/password sign-in verified with `bcryptjs` hashes against PostgreSQL `users` and tracked in `sessions`.
- **Cookie + CSRF + Token Controls**: `HttpOnly`, `SameSite`, and `Secure`-configurable cookies (`aa_access_token`, `aa_refresh_token`, `aa_csrf_token`) paired with double-submit HMAC CSRF validation (`X-CSRF-Token`) and refresh-token rotation with reuse detection.
- **Brute-Force & Lockout Protection**: Tracks `login_attempts` and locks accounts after configurable failed attempts (`MAX_FAILED_LOGIN_ATTEMPTS=5`, `ACCOUNT_LOCKOUT_MINUTES=15`).
- **Account Lifecycle & Recovery**: Single-use hashed `password_reset_tokens`, self-service password change (automatically invalidating active sessions), admin employee activation/deactivation, and optional RFC 6238 TOTP Two-Factor Authentication (`/2fa/setup`, `/2fa/verify`, `/2fa/disable`).

### 2.2 Role-Based & Record-Level Access Control (RBAC + BOLA/IDOR Defense)

- **Deny-by-Default Authorization**: Reusable Express middleware (`authenticate()`, `authorizeRole()`, `authorizePermission()`, `authorizeStudentAccess()`, `authorizeApplicationAccess()`, `authorizeDocumentAccess()`, `authorizePaymentAccess()`, `validateUploadToken()`).
- **35 Granular Permissions**: Covers `dashboard.view`, `employees.*`, `students.*` (including `students.assign`), `applications.*`, `documents.*`, `universities.*`, `eligibility.evaluate`, `payments.*`, `leads.*`, `reports.*`, `audit.read`, `settings.manage`, and `upload_tokens.manage`.
- **Counselor Record Scoping & Database RLS**: Employees can only view or mutate students, applications, leads, documents, and visa records assigned to them (`student_assignments` + PostgreSQL Row-Level Security policies).
- **Frontend Route & Action Guards**: TanStack Router guards (`ProtectedRoute`, `RoleGuard`, `PermissionGuard`), `useAuth()`, `usePermissions()`, permission-filtered sidebar navigation, automatic session-expiry logout, and `/unauthorized` view.

### 2.3 Student CRM & Intake Lifecycle

- **Comprehensive Student Profiles**: Personal info, 10-digit phone normalization, academic scores, English proficiency (`IELTS`, `TOEFL`, `IELTS & TOEFL`, `Duolingo`, `PTE`, `Other`, `Not Taken`), assigned counselor, and target intake.
- **PostgreSQL Student Persistence & Sync**: Create (`POST /api/v1/students`), update (`PATCH /api/v1/students/:id`), intake deferral (`POST /api/v1/students/:id/defer`), soft-archive (`DELETE /api/v1/students/:id`), and session hydration (`src/lib/backend-sync.ts`) persist full CRM metadata (`extra_metadata` JSONB + relational fields) directly in PostgreSQL across reloads.
- **22 Destination Countries**: `USA`, `UK`, `Canada`, `Australia`, `New Zealand`, `Ireland`, `Germany`, `Austria`, `France`, `Italy`, `Netherlands`, `Sweden`, `Finland`, `Denmark`, `Norway`, `Belgium`, `Spain`, `Czech Republic`, `Hungary`, `Switzerland`, `Malta`, `Cyprus`.
- **Intake Deferral Tracking**: Tracks `Current Intake Student` vs. `Deferred Student` statuses and records structured `deferral_events` (`deferredFromIntake`, `nextPreferredIntake`, `deferralDate`, `deferralReason`).
- **Process Type Classification**: `Complete Process`, `Admission Process Only`, `Visa Process Only`, and `Legacy / Unspecified`.

### 2.4 Applications Pipeline & Germany / Visa Workflows

- **17 Application Statuses**: `Added newly`, `New`, `Submitted`, `Cancelled`, `Not possible`, `NIBS`, `Shortlisting Sent`, `Applications Started`, `Applications on Hold`, `Offered`, `Waiting`, `Deferred`, `Dropped`, `Private Registered`, `Private Shifted`, `Still Thinking`, `Got Visa`.
- **Germany-Specific & Post-Offer Workflows**: Tracks **APS** handling (`Student` vs. `By Employee`), **Uni-Assist** submissions, **Blocked Account** status, **University Type** (`Public University` / `Private University`), **Enrollment Certificate** milestones, **Student Dorm** tracking, and visa applications (`/api/v1/visa`).

### 2.5 University Catalog & Eligibility Engine

- **University Management**: Search, filter, create, edit, duplicate, archive, and export partner university programs with country, course, branch, intake, fee, tuition, deadline, courier, MOI, GRE, German language/grade, and aptitude test requirements.
- **Automated Eligibility Matching**: Evaluates student academics, destination, and test scores against university requirements, returning match scores (`eligible`, `close`, `ineligible`), gaps, next steps, shortlist docking, and downloadable eligibility receipts.

### 2.6 Document Vault & Tokenized Student Upload Portal

- **8 Document Categories**: `Identity`, `Academic`, `Language`, `Financial`, `Application`, `University`, `Visa`, `Other` (supporting 26 unified document checklist rules).
- **Restricted Portal Links**: Generates SHA-256 hashed upload tokens with expiry (`UPLOAD_TOKEN_EXPIRY`), category allowlists, upload count limits, QR code generation (`uqr`), and share/revocation controls.
- **Secure Vault Storage & Verification**: Magic-byte signature & extension validation, executable/malware header checks, path traversal protection, randomized private vault storage, version tracking, short-lived HMAC-signed download URLs (`120s`), ZIP archive export (`jszip`), and counselor `Verified` / `Rejected` review trails.

### 2.7 Payments, Partial Installments & Webhooks

- **Server-Side Financial Integrity**: Tracks total fees, `paid_amount`, and server-calculated `remaining_balance` across methods (`Cash`, `Bank Transfer`, `UPI`, `Card`, `Other`), plus `PaymentStatus` (`Paid`, `Partially Paid`, `Pending`, `Overdue`).
- **Transactional Partial Payments & Refunds**: `FOR UPDATE` row locking prevents race-condition overpayments; supports `Idempotency-Key` deduplication and immutable `payment_audit_history` / `refunds` records.
- **Razorpay Webhook Support**: Strict HMAC verification (`x-razorpay-signature`) and event deduplication via `payment_webhook_events`.

### 2.8 Leads, Reports, Command Search & Audit Center

- **Lead Pipeline**: Tracks `Direct` and `B2B` leads across `New`, `Shortlisting`, `Applications`, `Offer`, and `Visa` stages with one-click conversion into assigned student records.
- **Reports & Multi-Format Export**: Filterable reports (`Student Registration`, `Employee Performance`, `Application Funnel`, `Payment Report`, `University Report`, `Visa Report`, `Status Report`) with **CSV** export and native client-side **PDF** generation (`src/lib/report-pdf.ts`).
- **Immutable Audit Center**: Records actor, role, action, module/resource, before/after changes, correlation `request_id`, IP address, and `user_agent` with sensitive-field redaction and PostgreSQL triggers blocking `UPDATE`/`DELETE` on `audit_logs`.
- **Global Command Search & UI Ergonomics**: `Cmd+K` / `Ctrl+K` quick command palette (`cmdk`), interactive charts (`recharts`), responsive sidebar, and Light/Dark/System theme switching.

---

## 3. Complete Technology Stack

| Layer                          | Technologies & Libraries                                                                                       | Purpose in Project                                                                                              |
| :----------------------------- | :------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------- |
| **Frontend Framework**         | **React 19**, **TypeScript 5.7**, **TanStack Start**, **TanStack Router**                                      | File-based SSR/SPA routing, route guards, role layouts (`/admin/*`, `/employee/*`, `/student-upload/$token`)    |
| **UI & Styling**               | **Tailwind CSS v4**, **Radix UI**, **Lucide React**, **tw-animate-css**, **Sonner**, **vaul**, **cmdk**        | Accessible dialogs, drawers, dropdowns, tabs, command palette, toasts, responsive utility styling               |
| **Data Grids, Charts & Forms** | **TanStack Table v8**, **TanStack Query v5**, **Recharts**, **React Hook Form**, **Zod v4**                    | Filterable tables, server caching, KPI/funnel visualizations, schema-validated forms                            |
| **Client State & Utilities**   | **Zustand v5**, **date-fns**, **clsx**, **tailwind-merge**, **jszip**, **uqr**, custom PDF builder             | Ephemeral/UI state (`theme`, `sidebarCollapsed`), date formatting, ZIP bundling, QR codes, binary `.pdf` export |
| **Backend API**                | **Node.js 22+**, **Express 5**, **TypeScript**                                                                 | Consolidated REST API (`/api/health`, `/api/ready`, `/api/v1/*`) in `backend/`                                  |
| **Security & Middleware**      | **bcryptjs**, **jose**, **Helmet 8**, **cors**, **express-rate-limit**, **cookie-parser**, **Pino**            | Password hashing, JWT/HMAC tokens, security headers, strict CORS, rate limiting, structured redacted logging    |
| **Database & Migrations**      | **PostgreSQL 16**, **Kysely**, **pg (`pg.Pool`)**, **PGLite** (`@electric-sql/pglite`, test/dev fallback only) | 37-table CRM schema, 4 versioned migrations (`001`–`004`), RLS policies, audit immutability triggers            |
| **Monorepo & Build Tooling**   | **pnpm Workspaces**, **Vite 8**, **Nitro**, **tsx**, **Vercel preset**                                         | Shared `@abroad-aspirants/shared` & `@abroad-aspirants/database` packages, unified `npm start` runner           |
| **Testing & Code Quality**     | **Vitest**, **Supertest**, **Playwright**, **Node `node --test`**, **ESLint 9**, **Prettier 3**                | Unit, domain regression, RBAC/IDOR security integration tests, typechecking, linting                            |

---

## 4. Architecture & Monorepo Structure

```text
Abroad-Aspiriants_Sai-main/
├── src/                        # Active TanStack Start + React 19 frontend
│   ├── routes/                 # Protected admin, employee, login, unauthorized & upload routes
│   ├── pages/                  # Page modules (Dashboard, Students, Applications, Documents, etc.)
│   ├── components/             # Reusable UI primitives, layouts, dialogs, drawers & guards
│   └── lib/                    # Auth helpers, eligibility engine, PDF/ZIP/QR generators, types
├── backend/                    # Consolidated Express 5 REST API server
│   └── src/
│       ├── config/             # Zod-validated environment configuration
│       ├── middleware/         # Auth, RBAC, record-level IDOR, CSRF, rate-limit, error handler
│       ├── routes/             # 11 route modules (/api/health, /api/ready, /api/v1/*)
│       ├── services/           # Business logic (auth, students, payments, documents, audit, CRM)
│       ├── repositories/       # PostgreSQL / PGLite query layer
│       ├── validators/         # Zod request schemas
│       └── tests/              # Vitest + Supertest security & rate-limit test suites
├── database/                   # PostgreSQL connection pool, Kysely migrations & seeds
│   ├── migrations/             # 001_extensions .. 004_row_level_security
│   └── scripts/                # migrate.ts, rollback.ts, seed.ts
├── packages/
│   └── shared/                 # Shared TypeScript enums, permission constants & contracts
├── scripts/                    # Unified start-all.mjs, migrate.mjs, check-auth-invariant & regression tests
└── docs/                       # Security audit, RBAC matrix, API, DB & deployment documentation
```

---

## 5. Local Development, Testing & Verification Commands

```bash
# 1. Install workspace dependencies
pnpm install

# 2. Apply PostgreSQL migrations and seed demo admin/employee accounts
npm run db:migrate
npm run db:seed:dev

# 3. Run backend (Express 5 on PORT=8000 / 5000) + frontend (Vite on PORT=8080) together
npm start

# 4. Run typechecking, linting, builds, and tests
npm run typecheck
npm --prefix backend run typecheck
npm --prefix database run typecheck
npm --prefix packages/shared run typecheck
npm run lint
npm run backend:build
npm test
npm run backend:test
npm run check:auth
```

---

## 6. Related Documentation Index

- [README.md](../README.md) — Quick start and platform overview
- [SECURITY_AUDIT.md](SECURITY_AUDIT.md) — Initial vulnerability audit and remediation plan
- [AUTHENTICATION.md](AUTHENTICATION.md) — Session, cookie, CSRF, lockout, and 2FA architecture
- [AUTHORIZATION.md](AUTHORIZATION.md) — RBAC middleware and IDOR prevention
- [PERMISSION_MATRIX.md](PERMISSION_MATRIX.md) — Full 35-permission role mapping
- [API_DOCUMENTATION.md](API_DOCUMENTATION.md) — REST endpoints and authorization rules
- [DATABASE_ARCHITECTURE.md](DATABASE_ARCHITECTURE.md) — Schema ER diagram, constraints, triggers, and RLS
- [SECURITY_IMPLEMENTATION_REPORT.md](SECURITY_IMPLEMENTATION_REPORT.md) — Summary of security fixes and remaining items
- [TESTING_REPORT.md](TESTING_REPORT.md) — Verification matrix
- [DEPLOYMENT_GUIDE.md](DEPLOYMENT_GUIDE.md) — Production setup and environment requirements
