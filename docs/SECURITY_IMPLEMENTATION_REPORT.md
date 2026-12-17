# Security Implementation Report — Abroad Aspirants CRM

## 1. Security Issues Identified & Remediated

| #   | Vulnerability / Gap                                                  | Remediation Implemented                                                                                                                                                                                                          |
| :-- | :------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Client-only simulated login & plaintext seed passwords               | Implemented PostgreSQL-backed auth (`backend/src/services/auth.service.ts`), bcrypt hashing, server sessions (`sessions` table), and wired `src/routes/login.tsx` to `/api/v1/auth/login`.                                       |
| 2   | Sensitive CRM records & hardcoded encryption key in `localStorage`   | Removed `currentUser`, `employees`, `students`, `payments`, `documents`, `portals`, and `auditEvents` from Zustand `partialize` in `src/lib/store.ts`; only UI `theme` and `sidebarCollapsed` persist locally.                   |
| 3   | Revoked/logged-out access tokens remained valid until expiry         | `authenticate()` verifies an active, unrevoked, unexpired `sessions` row in PostgreSQL on every request.                                                                                                                         |
| 4   | Missing brute-force lockout, password reset, password rotation & 2FA | Added `login_attempts` tracking, 5-attempt account lockout, `password_reset_tokens`, `change-password` (revoking all user sessions), and RFC 6238 TOTP 2FA.                                                                      |
| 5   | Hardcoded JWT/CSRF fallback secrets & production PGLite fallback     | `backend/src/config/env.ts` and `database/src/client.ts` fail fast in production if `DATABASE_URL`, `SESSION_SECRET`/`JWT_SECRET_KEY`, or `CSRF_SECRET_KEY` are missing.                                                         |
| 6   | Missing granular RBAC & record-level IDOR checks                     | Seeded 35 permissions; added `authorizeRole`, `authorizePermission`, `authorizeStudentAccess`, `authorizeApplicationAccess`, `authorizeDocumentAccess`, `authorizePaymentAccess`, and PostgreSQL RLS policies.                   |
| 7   | Permissive default employee payment access                           | Updated `src/lib/access.ts` (`canViewPayments`) and backend `payments.routes.ts` to deny-by-default unless explicitly authorized.                                                                                                |
| 8   | Weak upload portal & vault controls                                  | Added SHA-256 hashed `document_upload_tokens` with category & upload-count caps, magic-byte signature validation, malware/executable header checks, normalized path traversal checks, and short-lived HMAC signed download URLs. |
| 9   | Unvalidated/optional payment webhook & missing payment audit trail   | Enforced strict Razorpay HMAC signature verification, server-side balance calculation, `FOR UPDATE` transactional partial payments, `Idempotency-Key` deduplication, and `payment_audit_history`.                                |
| 10  | Mutable audit logs & incomplete audit fields                         | Added `actor_role`, `changed_fields`, `request_id`, `user_agent`, field redaction, and PostgreSQL immutability triggers (`prevent_audit_log_mutation`) blocking `UPDATE`/`DELETE`.                                               |

---

## 2. Remaining Risks & Manual Configuration

1. **Legacy Directories Retained for Compatibility**: `apps/server/` remains in the repository per non-destructive preservation; `docker-compose.yml` now builds `backend/Dockerfile` (`@abroad-aspirants/backend`) directly.
2. **Full Frontend-to-Backend Data Migration**: `src/lib/backend-sync.ts` now syncs student create, update, deferral, and soft-archive operations with PostgreSQL (`/api/v1/students`) and hydrates backend student records on login/session restore. Remaining CRM tabs (leads, applications, documents, payments, universities, reports, audit, settings) still retain `mock-data.ts` defaults alongside backend `/api/v1/*` routes until converted to full server queries.
3. **Production Dependency Audit**: Transitive `tinypool`, `@vitest/mocker`, and `better-auth > vitest` advisories are resolved via `pnpm-workspace.yaml` overrides (`pnpm audit --prod` passes with `0` vulnerabilities).
4. **Production Secrets**: Before production launch, set `DATABASE_URL`, strong random 32+ char `SESSION_SECRET` / `CSRF_SECRET_KEY`, `COOKIE_SECURE=true`, `CORS_ORIGIN`, and `RAZORPAY_WEBHOOK_SECRET`.
