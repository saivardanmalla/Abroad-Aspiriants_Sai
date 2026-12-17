# Abroad Aspirants — Student Operations Platform

Abroad Aspirants is a full-stack international education consultancy CRM and student operations platform built to manage student onboarding, university eligibility assessment and shortlisting, multi-stage applications, tokenized document portals, installment payments, leads, visa workflows, reports, and immutable audit trails across 22 destination countries.

---

## 🚀 Key Features

- **Role-Based & Record-Level Access (RBAC + RLS)**:
  - **Admin**: Full organizational visibility across dashboards, counselors, granular employee permissions, students, applications, universities, payments, leads, CSV/PDF reports, audit logs, and system settings.
  - **Employee**: Scoped access limited strictly to assigned students, assigned leads, applications, document verification, eligibility evaluation, and explicitly authorized payment views.
  - **Student Upload Portal**: Tokenized, passwordless document upload experience (`/student-upload/:token`) protected by SHA-256 hashed, expiring, revocable, category-restricted links.
- **Student CRM & Intake Management**: Personal, academic, and English-test profiles across 22 countries, process-type tracking (`Complete Process`, `Admission Process Only`, `Visa Process Only`), intake deferrals, and counselor assignment history.
- **Application & Visa Workflows**: 17-stage application pipeline plus Germany-specific tracking (APS, Uni-Assist, Blocked Account, Public/Private University, Enrollment Certificate, Student Dorm) and visa application records.
- **University Catalog & Eligibility Engine**: Partner university search/management, automated eligibility scoring against student academics/scores, shortlist creation, and downloadable eligibility receipts.
- **Secure Document Vault**: 8 document categories, magic-byte and extension validation, randomized private vault storage, short-lived HMAC-signed download URLs, version history, and ZIP/PDF exports.
- **Payments & Installments**: Server-calculated balances, `FOR UPDATE` transactional installment logging, `Idempotency-Key` deduplication, refund records, Razorpay webhook signature verification, and payment audit history.
- **Reports & Audit Center**: Exportable CSV and generated `.pdf` reports plus PostgreSQL trigger-protected immutable audit logs (`audit_logs`).

---

## 🛠️ Tech Stack

### Frontend

- **Framework & Routing**: [React 19](https://react.dev/), [TypeScript](https://www.typescriptlang.org/), [TanStack Start](https://tanstack.com/start), [TanStack Router](https://tanstack.com/router)
- **Styling & UI**: [Tailwind CSS v4](https://tailwindcss.com/), [Radix UI](https://www.radix-ui.com/), Lucide Icons, Sonner, `cmdk`, `vaul`
- **Data, Forms & State**: TanStack Query v5, TanStack Table v8, React Hook Form, Zod v4, Zustand v5, Recharts
- **Client Document Utilities**: `jszip`, `uqr`, `date-fns`, custom PDF generator (`src/lib/report-pdf.ts`)

### Backend & Database

- **API Server**: Node.js 22+, [Express 5](https://expressjs.com/), TypeScript, Zod v4, Pino
- **Security**: `bcryptjs`, `jose`, `helmet`, `cors`, `express-rate-limit`, `cookie-parser`, HMAC double-submit CSRF, RFC 6238 TOTP 2FA
- **Database**: PostgreSQL 16 (`pg` connection pool), [Kysely](https://kysely.dev/) query builder & versioned migrations, Row-Level Security (RLS), and `@electric-sql/pglite` restricted to test/development fallback

### Workspace, Testing & Deployment

- **Monorepo & Build**: pnpm workspaces (`backend`, `database`, `packages/shared`, `frontend`), Vite 8, Nitro (Vercel preset), Docker Compose
- **Testing & Quality**: Vitest, Supertest, Playwright, Node built-in test runner (`node --test`), ESLint 9, Prettier 3

---

## 💻 Getting Started

### Prerequisites

- Node.js 20+ (recommended Node 22+)
- pnpm / npm
- PostgreSQL 16+ (or Docker Compose via `docker-compose.yml`)

### Installation

```bash
# Install workspace dependencies
pnpm install

# Configure environment variables
cp .env.example .env
# Update DATABASE_URL, SESSION_SECRET, CSRF_SECRET_KEY, and PORT in .env
```

### Database Setup & Running Locally

```bash
# 1. Apply versioned PostgreSQL migrations
npm run db:migrate

# 2. Seed development Admin & Employee demo accounts
npm run db:seed:dev

# 3. Start both the Express 5 backend and Vite + TanStack Start frontend together
npm start
```

- **Frontend UI**: `http://localhost:8080` (proxies `/api/*` to the backend port configured in `.env`, e.g., `8000` or default `5000`)
- **Health & DB Readiness**: `http://localhost:8000/api/health` and `http://localhost:8000/api/ready`

### Development Demo Credentials

Use `npm run db:seed:dev` in development to seed:

- **Admin**: `admin@demo.com` / `demo`
- **Employee**: `employee@demo.com` / `demo`

---

## 🧪 Verification & Testing Commands

```bash
npm run typecheck
npm --prefix backend run typecheck
npm --prefix database run typecheck
npm --prefix packages/shared run typecheck
npm run lint
npm test
npm run backend:test
npm run backend:build
npm run check:auth
```

---

## 📚 Documentation

- **[Complete Project Overview, Features & Stack](docs/PROJECT_DOCUMENTATION.md)**
- [Security Audit](docs/SECURITY_AUDIT.md)
- [Authentication Architecture](docs/AUTHENTICATION.md)
- [Authorization & RBAC](docs/AUTHORIZATION.md)
- [Permission Matrix](docs/PERMISSION_MATRIX.md)
- [API Documentation](docs/API_DOCUMENTATION.md)
- [Database Architecture](docs/DATABASE_ARCHITECTURE.md)
- [Security Implementation Report](docs/SECURITY_IMPLEMENTATION_REPORT.md)
- [Testing Report](docs/TESTING_REPORT.md)
- [Production Deployment Guide](docs/DEPLOYMENT_GUIDE.md)

---

## 📦 Building & Deployment

```bash
npm run build
```

This builds the TanStack Start + Nitro production bundle, compiles `@abroad-aspirants/shared` and `@abroad-aspirants/backend`, and runs database migrations. The project includes built-in Nitro Vercel compatibility (`vercel.json` / `nitro` preset) as well as `docker-compose.yml` for containerized PostgreSQL and backend execution.
