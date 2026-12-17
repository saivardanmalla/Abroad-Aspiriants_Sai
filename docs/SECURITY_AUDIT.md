# Security Audit & Implementation Plan — Abroad Aspirants CRM

## 1. Executive Summary

This audit evaluates the existing **Abroad Aspirants — Student Operations Platform** across all active and in-progress workspace packages (`src/`, `apps/server/`, `backend/`, `database/`, `packages/shared/`, `migrations/`, and `scripts/`).

The application contains solid domain workflows (22 destination countries, 17 application statuses, intake deferral tracking, Germany APS/Uni-Assist workflows, 8 document categories, tokenized upload portals, and payment balance logic), but has **critical authentication, authorization, secret-management, and persistence vulnerabilities** that prevent production deployment in its current state.

---

## 2. Critical & High-Severity Findings

### 2.1 Authentication & Credential Management

1. **Simulated Frontend-Only Authentication (`src/routes/login.tsx`, `src/lib/store.ts`, `src/lib/mock-data.ts`)**
   - `login()` compares plaintext email/password against client-side seeded `employees` state with no server verification, no password hashing, and no session issuance.
   - Demo credentials (`admin@demo.com` / `demo`, `employee@demo.com` / `demo`) and employee passwords are present in client-side seed state.
2. **Insecure `localStorage` Persistence & Hardcoded Client Encryption Key (`src/lib/credential-crypto.ts`, `src/lib/store.ts`)**
   - `useAppStore` persists `currentUser`, `employees`, `students`, `payments`, `documents`, `portals`, and `auditEvents` to `localStorage` under `abroad-aspirants-docs-v1`.
   - `credentialStorage()` uses a hardcoded PBKDF2 passphrase (`"abroad-aspirants-credential-key-v1"`) and salt (`"abroad-aspirants-cred-salt-v1"`) in client-side JS, offering no confidentiality against XSS or local inspection.
3. **Hardcoded Fallback Secrets in Backend (`apps/server/src/config.ts`)**
   - `JWT_SECRET_KEY` and `CSRF_SECRET_KEY` default to predictable hardcoded strings (`dev-only-pern-jwt-secret-change-in-production-32c`) if unset, even in production.
4. **No Session Revocation Enforcement on Access Tokens (`apps/server/src/middleware/auth.ts`)**
   - `requireAuth` validates the JWT signature and `users.is_active`, but never verifies that `payload.sid` exists as an active, unrevoked, unexpired session in PostgreSQL. After `/logout`, access tokens remain valid until expiry.
5. **Missing Account Lockout, Password Reset & Session Invalidation (`apps/server/src/routes/auth.ts`)**
   - No `login_attempts` tracking or brute-force lockout protection.
   - No password reset token flow, password change endpoint, or bulk session revocation after password changes/deactivation.
   - Cookie-based `/refresh` lacks CSRF validation.

### 2.2 Authorization, RBAC & IDOR / BOLA Vulnerabilities

6. **Missing Granular Permission Enforcement (`apps/server/src/routes/*`)**
   - `requireRoles` only checks coarse role names on a handful of endpoints (`employees POST`, `analytics/audit-logs`, `universities POST`). Most routes only call `requireAuth` with zero permission checks (`students.*`, `applications.*`, `documents.*`, `payments.*`, `leads.*`, `upload_tokens.manage`).
7. **Broken Object Level Authorization (IDOR) Across Modules (`apps/server/src/routes/*`)**
   - `documents.ts`: Any authenticated employee can mint (`POST /portal-tokens`) or revoke (`POST /portal-tokens/:tokenId/revoke`) upload tokens for **any** student, and verify/reject (`POST /:documentId/verify`) **any** student's documents.
   - `payments.ts`: `GET /` returns all organization payments and `POST /` creates payments for any student without checking `payments.read` / `payments.create` or counselor assignment.
   - `leads.ts`: `POST /:id/convert` does not verify `assigned_counselor_id` for counselor-only users.
   - `universities.ts`: `POST /eligibility/evaluate/:studentId` does not check student assignment.
   - `visa.ts`: `GET /` and `POST /` expose and mutate all org visa applications without counselor scoping or Zod validation.
   - `analytics.ts`: `GET /dashboard` exposes organization-wide student counts and revenue totals to all employees.
8. **Permissive Default Payment Access in UI (`src/lib/access.ts`)**
   - `canViewPayments()` grants employees payment visibility by default (`user.canViewPayments !== false`) rather than deny-by-default explicit authorization.

### 2.3 Document Vault & Upload Portal Risks (`apps/server/src/routes/documents.ts`)

9. **Weak Path Traversal Check**: `target.startsWith(root)` without trailing `path.sep` can be bypassed with sibling directory names sharing the same prefix.
10. **Missing File Signature (Magic-Byte) & Extension Validation**: Upload relies solely on the client-supplied `Content-Type` header and filename, with no magic-byte inspection, category allowlist enforcement on upload tokens, or upload count caps.
11. **Missing Authorized Document Download Endpoint & Signed Download Tokens**.

### 2.4 Payment & Webhook Risks (`apps/server/src/routes/payments.ts`)

12. **Optional Razorpay Webhook Verification**: If `RAZORPAY_WEBHOOK_SECRET` is unset, signature validation is skipped completely, allowing forged payment capture webhooks.
13. **Missing Server-Side Balance Aggregation, Partial Payment Audit History & Idempotency Keys** on manual payment creation/updates.

### 2.5 Duplicate Backend Services & Database Gaps

14. **Duplicate Backends**: `apps/server/` (partial PERN API), `backend/` (Express 5 skeleton), `database/` (Kysely client + minimal 3-table types), and `src/lib/db.ts` (PGLite/Neon helper) coexist without unified auth/RBAC/API consolidation.
15. **Missing Security Tables & Constraints**: No `sessions`, `login_attempts`, `password_reset_tokens`, `student_assignments`, `payment_audit_history`, `idempotency_keys`, or immutable `audit_logs` protections (triggers/missing `actor_role`, `request_id`, `changed_fields`, `user_agent`).
16. **Production PGLite Fallback Risk**: `apps/server/src/db/client.ts` falls back to PGLite whenever `DATABASE_URL` is unset, even if `NODE_ENV=production`.

---

## 3. Remediation Plan (Phases 2–10)

1. **Phase 2 (Database & Backend Consolidation)**: Consolidate into `backend/src/` using `database/` + PostgreSQL (restricting PGLite strictly to `NODE_ENV === 'test'` or explicit `ALLOW_PGLITE_FALLBACK=true` in development). Add migration `0003_security_rbac_sessions.sql` with all missing security tables, constraints, indexes, RLS policies, and `audit_logs` immutability triggers.
2. **Phase 3 (Authentication)**: Implement `bcryptjs` password hashing, PostgreSQL-backed sessions (`sessions` table), `HttpOnly` + `SameSite` + `Secure` cookies, HMAC-bound CSRF protection, failed login tracking & lockout, password reset & change password (revoking all sessions), account activation/deactivation, and optional TOTP 2FA.
3. **Phase 4–5 (RBAC, Granular Permissions & Record-Level Isolation)**: Seed all 34 granular permissions, bind `admin` and `employee` roles, implement `authenticate()`, `authorizeRole()`, `authorizePermission()`, `authorizeStudentAccess()`, `authorizeApplicationAccess()`, `authorizeDocumentAccess()`, `authorizePaymentAccess()`, and `validateUploadToken()` with deny-by-default and counselor assignment checks.
4. **Phase 6 (Frontend Protection)**: Add `useAuth()`, `usePermissions()`, `hasRole()`, `hasPermission()`, `ProtectedRoute`, `RoleGuard`, `PermissionGuard`, `/unauthorized` route, permission-aware sidebar/buttons, session expiry auto-logout, and strip sensitive credentials/CRM data from `localStorage` persistence in `src/lib/store.ts`.
5. **Phase 7–8 (Documents, Payments, API Security & Audit Logging)**: Add magic-byte validation, category-scoped & count-capped hashed upload tokens, private vault storage with signed download URLs, transaction-safe partial payments with idempotency, Helmet/rate-limits/CORS/correlation IDs/redacted logging, and immutable audit trails.
6. **Phase 9–10 (Testing & Documentation)**: Add comprehensive Vitest + Supertest security integration tests, run all existing 59 regression tests + backend tests + typechecks + builds + audit checks, and produce all architectural and operational docs.
