# API Documentation — Abroad Aspirants CRM

Base URL: `/api` (health/readiness) and `/api/v1` (authenticated CRM API).

All `/api/v1/*` endpoints (except `/auth/login`, `/auth/refresh`, `/auth/password-reset/*`, `/documents/portal/:token*`, `/documents/download`, and `/payments/webhooks/razorpay`) require `authenticate()` via either `aa_access_token` `HttpOnly` cookie (+ `X-CSRF-Token` on mutations) or `Authorization: Bearer <token>`.

---

## 1. Health & Readiness

- `GET /api/health` — Liveness probe (`200 OK`).
- `GET /api/ready` — Database readiness check (`SELECT 1`; `200` or `503`).

## 2. Authentication (`/api/v1/auth`)

- `POST /login` — Email/password (+ optional `totp_code`) login; sets `aa_access_token`, `aa_refresh_token`, `aa_csrf_token`. Rate-limited; enforces lockout after 5 failures.
- `POST /refresh` — Rotates refresh token & server session; revokes token family on reuse; enforces CSRF for cookie clients.
- `POST /logout` — Revokes current session in PostgreSQL and clears cookies.
- `POST /logout-all` — Revokes all active sessions for the signed-in user.
- `GET /me` — Returns current principal (`id`, `organization_id`, `roles`, `permissions`, `employee_id`).
- `GET /sessions` — Lists recent/active sessions for the signed-in user.
- `POST /change-password` — Verifies current password, updates bcrypt hash, and invalidates all active sessions.
- `POST /password-reset/request` — Issues hashed single-use reset token (generic response to prevent email enumeration).
- `POST /password-reset/confirm` — Validates reset token, updates password, clears lockout, revokes all active sessions.
- `POST /2fa/setup` — Generates Base32 TOTP secret & `otpauth://` URI.
- `POST /2fa/verify` — Verifies 6-digit TOTP code and enables 2FA.
- `POST /2fa/disable` — Disables TOTP 2FA for the authenticated user.

## 3. Employees & Permissions (`/api/v1/employees`)

- `GET /` (`employees.read`) — Lists organization employees and their effective permissions.
- `POST /` (`admin` + `employees.create`) — Creates user, employee profile, role, and permission set.
- `PUT /:id/permissions` (`admin` + `employees.update`) — Updates an employee's granular permissions.
- `PATCH /:id/status` (`admin` + `employees.update`) — Activates or deactivates an employee (deactivation immediately revokes all sessions).
- `GET /tasks` (`dashboard.view`) — Lists tasks scoped to counselor or organization.

## 4. Students (`/api/v1/students`)

- `GET /` (`students.read`) — Paginated, searchable student list (admin: org; employee: assigned only).
- `POST /` (`students.create`) — Creates student record, `extra_metadata`, and active assignment.
- `GET /:id` (`students.read` + `authorizeStudentAccess`) — Fetches student profile if authorized.
- `PATCH /:id` (`students.update` + `authorizeStudentAccess`) — Updates student profile fields and merges JSONB `extra_metadata`.
- `DELETE /:id` (`students.delete` + `authorizeStudentAccess`) — Soft-archives a student (`is_archived = TRUE`) with immutable audit logging.
- `POST /:id/assign` (`students.assign` + `authorizeStudentAccess`) — Reassigns student counselor in `students` and `student_assignments`.
- `POST /:id/defer` (`students.update` + `authorizeStudentAccess`) — Records intake deferral and `student_deferral_events` audit entry.

## 5. Applications (`/api/v1/applications`)

- `GET /` (`applications.read`) — Scoped applications list.
- `POST /` (`applications.create` + `authorizeStudentAccess`) — Creates application & status history.
- `PATCH /:id/status` (`applications.update` + `authorizeApplicationAccess`) — Updates application status & appends status history.

## 6. Documents & Student Upload Portal (`/api/v1/documents`)

- `GET /` (`documents.read`) — Scoped document list.
- `POST /portal-tokens` (`upload_tokens.manage` + `authorizeStudentAccess`) — Creates SHA-256 hashed upload token with category & upload-count restrictions.
- `POST /portal-tokens/:tokenId/revoke` (`upload_tokens.manage`) — Revokes portal token (counselor ownership verified).
- `GET /portal/:token` (`validateUploadToken`) — Minimal student portal metadata + existing document statuses.
- `POST /portal/:token/upload` (`validateUploadToken`) — Validates category, upload count, MIME/extension/magic bytes, malware scan, saves private vault file, creates version `1`.
- `GET /:documentId/download-url` (`documents.read` + `authorizeDocumentAccess`) — Issues short-lived (120s) HMAC-signed download URL.
- `GET /download?token=...` — Streams private vault file after verifying signed download token and clean quarantine status.
- `POST /:documentId/verify` (`documents.verify` + `authorizeDocumentAccess`) — Records `Verified` / `Rejected` / `Resubmission` decision & audit trail.

## 7. Payments (`/api/v1/payments`)

- `GET /` (`payments.read`) — Scoped payments with server-calculated `remaining_balance`.
- `POST /` (`payments.create` + `authorizeStudentAccess`) — Creates payment record (`Idempotency-Key` supported).
- `POST /:id/installments` (`payments.update` + `authorizePaymentAccess`) — Transactional partial payment with `FOR UPDATE` locking, overpayment prevention, `Idempotency-Key`, and `payment_audit_history`.
- `POST /:id/refund` (`admin` + `payments.update` + `authorizePaymentAccess`) — Records refund & updates payment audit history.
- `POST /webhooks/razorpay` — Strictly verifies `x-razorpay-signature` HMAC against `RAZORPAY_WEBHOOK_SECRET` and deduplicates via `payment_webhook_events`.

## 8. Leads, Universities, Visa & Analytics

- `GET/POST /api/v1/leads`, `POST /api/v1/leads/:id/convert` (`leads.*`, counselor-scoped).
- `GET/POST /api/v1/universities`, `POST /api/v1/universities/eligibility/evaluate/:studentId` (`universities.*`, `eligibility.evaluate` + `authorizeStudentAccess`).
- `GET/POST /api/v1/visa` (`applications.read/create` + `authorizeStudentAccess`).
- `GET /api/v1/analytics/dashboard` (`dashboard.view`), `GET /reports` (`admin` + `reports.view`), `GET /reports/export` (`admin` + `reports.export`), `GET /audit-logs` (`admin` + `audit.read`), `GET/PUT /settings` (`admin` + `settings.manage`).
