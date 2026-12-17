# Database Architecture — Abroad Aspirants CRM

## 1. PostgreSQL Connection & Migrations

- **Authoritative Database**: PostgreSQL (`DATABASE_URL` via `pg.Pool` in `database/src/client.ts` and `backend/src/repositories/db.ts`).
- **PGLite Fallback Policy**: Restricted strictly to `NODE_ENV=test` or explicit local development fallback (`ALLOW_PGLITE_FALLBACK=true` or unset `DATABASE_URL` when `NODE_ENV=development`). Production (`NODE_ENV=production`) fails fast if `DATABASE_URL` is missing.
- **Versioned Kysely Migrations (`database/migrations/`)**:
  1. `001_extensions.ts` — Enables `pgcrypto` and `citext`.
  2. `002_core_crm_schema.ts` — Idempotent creation of all 37 core CRM tables (`organizations`, `branches`, `users`, `roles`, `permissions`, `user_roles`, `role_permissions`, `employees`, `students`, `applications`, `documents`, `document_versions`, `payments`, `invoices`, `refunds`, `leads`, `universities`, `visa_applications`, `audit_logs`, etc.).
  3. `003_security_rbac_sessions.ts` — Adds `sessions`, `login_attempts`, `password_reset_tokens`, `student_assignments`, `document_upload_tokens`, `payment_audit_history`, `idempotency_keys`, lockout columns on `users`, payment check constraints, `audit_logs` immutability triggers (`prevent_audit_log_mutation`), and seeds all 35 RBAC permissions.
  4. `004_row_level_security.ts` — Enables PostgreSQL Row-Level Security (RLS) on `students`, `applications`, `documents`, `payments`, `leads`, `audit_logs`, `sessions`, and `document_upload_tokens`.

---

## 2. Core Entity Relationships

```mermaid
erDiagram
  organizations ||--o{ users : contains
  organizations ||--o{ employees : employs
  organizations ||--o{ students : manages
  users ||--o| employees : maps_to
  users ||--o{ sessions : owns
  users ||--o{ login_attempts : logs
  users ||--o{ password_reset_tokens : requests
  users ||--o{ user_roles : assigned
  roles ||--o{ user_roles : granted_to
  roles ||--o{ role_permissions : includes
  permissions ||--o{ role_permissions : mapped_by
  employees ||--o{ student_assignments : assigned
  students ||--o{ student_assignments : assigned_to
  students ||--o{ applications : submits
  students ||--o{ documents : owns
  documents ||--o{ document_versions : versions
  students ||--o{ document_upload_tokens : scoped_to
  students ||--o{ payments : billed_for
  payments ||--o{ payment_audit_history : tracks
  payments ||--o{ refunds : refunds
```

---

## 3. Data Integrity & Security Constraints

- **Unique Constraints**: `(organization_id, email)` on `users`, `(organization_id, student_code)` on `students`, `token_hash` on `sessions`, `password_reset_tokens`, and `document_upload_tokens`, plus partial unique index `uq_student_assignments_active` enforcing at most one active counselor assignment per student.
- **Check Constraints**: `chk_payments_amount_positive` (`amount > 0`), `chk_payments_paid_bounds` (`paid_amount >= 0 AND paid_amount <= amount`), upload limits (`max_uploads > 0 AND max_uploads <= 200`).
- **Audit Immutability**: `trg_audit_logs_no_update` and `trg_audit_logs_no_delete` reject any `UPDATE` or `DELETE` on `audit_logs`.
- **Financial Immutability**: `payment_audit_history` uses `ON DELETE RESTRICT` on `payment_id` and `student_id`.
