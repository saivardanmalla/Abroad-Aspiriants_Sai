# Production Deployment Guide — Abroad Aspirants CRM

## 1. Required Production Environment Variables

Configure all secrets securely in your deployment platform (never commit `.env` files):

- `NODE_ENV=production`
- `PORT=5000` (backend API)
- `DATABASE_URL=postgresql://<user>:<url_encoded_password>@<host>:5432/abroad_aspirants?sslmode=require`
- `ALLOW_PGLITE_FALLBACK=false`
- `SESSION_SECRET` / `JWT_SECRET_KEY` (at least 32 cryptographically random characters)
- `CSRF_SECRET_KEY` (at least 32 cryptographically random characters)
- `COOKIE_SECURE=true`
- `COOKIE_SAMESITE=lax` (or `none` with HTTPS if cross-site)
- `FRONTEND_URL` & `CORS_ORIGIN` (exact HTTPS frontend origin)
- `LOCAL_STORAGE_DIR` (private non-public directory outside web root)
- `RAZORPAY_WEBHOOK_SECRET` (required for payment webhook signature validation)

---

## 2. Database Migration & Verification

Run versioned Kysely migrations against production PostgreSQL before starting the server:

```bash
cd database
node --env-file-if-exists=../.env ./node_modules/tsx/dist/cli.mjs scripts/migrate.ts
```

Verify readiness:

- `GET /api/health` -> `200 {"status":"ok"}`
- `GET /api/ready` -> `200 {"status":"ready","database":"ok"}`

---

## 3. Build & Start Commands

```bash
# 1. Install dependencies
pnpm install

# 2. Build consolidated backend
npm --prefix backend run build

# 3. Build TanStack Start + Vite frontend
npm run build

# 4. Run backend (with graceful SIGINT/SIGTERM shutdown)
NODE_ENV=production node backend/dist/server.js
```

---

## 4. Backup & Restoration

- **Backup (PostgreSQL custom format)**:
  ```bash
  pg_dump -Fc -d "$DATABASE_URL" -f abroad_aspirants_$(date +%Y%m%d_%H%M%S).dump
  ```
- **Restore (into a clean or target database)**:
  ```bash
  pg_restore --no-owner --role=postgres -d "$DATABASE_URL" abroad_aspirants_YYYYMMDD_HHMMSS.dump
  ```
- Schedule daily automated encrypted backups of both PostgreSQL and the private document storage vault (`LOCAL_STORAGE_DIR` or object storage bucket).
