# Authorization & Access Control Architecture

## 1. Deny-by-Default Model

All protected backend endpoints enforce `authenticate()` followed by role, permission, and record-level authorization middleware in `backend/src/middleware/auth.middleware.ts`. Client-supplied roles, permissions, user IDs, or organization IDs are never trusted; `req.principal` is always hydrated from PostgreSQL.

```mermaid
flowchart TD
  Req["Incoming Request"] --> Auth["authenticate() — Verify JWT, Active DB Session & CSRF"]
  Auth --> Role["authorizeRole() — Check Admin / Employee Role"]
  Role --> Perm["authorizePermission() — Check Granular Permission Code"]
  Perm --> Record["authorizeStudent/Application/Document/PaymentAccess() — Verify Counselor Assignment & Org ID"]
  Record --> Tx["withTransaction(..., principal) — SET LOCAL RLS Context"]
  Tx --> Handler["Controller / Service Execution"]
```

---

## 2. Reusable Backend Middleware (`backend/src/middleware/auth.middleware.ts`)

| Middleware                      | Purpose                                                                                                             |
| :------------------------------ | :------------------------------------------------------------------------------------------------------------------ |
| `authenticate()`                | Validates JWT, active `sessions` row, active/unlocked `users` row, and CSRF token on cookie mutations.              |
| `authorizeRole(...roles)`       | Verifies `req.principal` holds one of the allowed roles (or `admin` / `super_admin`).                               |
| `authorizePermission(...perms)` | Verifies `req.principal` holds all required granular permission codes.                                              |
| `authorizeStudentAccess()`      | Enforces organization scoping and counselor assignment (`students.assigned_counselor_id` or `student_assignments`). |
| `authorizeApplicationAccess()`  | Enforces organization and counselor scoping on `applications/:id`.                                                  |
| `authorizeDocumentAccess()`     | Enforces organization and counselor scoping on `documents/:documentId`.                                             |
| `authorizePaymentAccess()`      | Requires `payments.read` permission plus counselor assignment on `payments/:id`.                                    |
| `validateUploadToken()`         | Validates SHA-256 hashed external student upload portal tokens (`document_upload_tokens`).                          |

---

## 3. Record-Level Authorization & PostgreSQL RLS

- **Admin**: Accesses all records belonging to their `organization_id`.
- **Employee / Counselor**: Accesses only students assigned to their `employeeId` (via `students.assigned_counselor_id` and `student_assignments`), along with those assigned students' applications, documents, leads, and (only when explicitly granted `payments.read`) payments.
- **PostgreSQL Row-Level Security (`database/migrations/004_row_level_security.ts`)**: `withTransaction(..., principal)` sets transaction-local GUCs (`app.rls_enforced`, `app.current_org_id`, `app.is_admin`, `app.current_employee_id`) so RLS policies enforce tenant and counselor isolation inside PostgreSQL as defense in depth.
- **Unauthorized Attempts**: Blocked cross-counselor or cross-resource accesses (`403`) record `security.idor_blocked` / `security.unauthorized_permission` events in `audit_logs`.

---

## 4. Frontend Route & UI Authorization (`src/lib/auth-rbac.tsx`)

- `useAuth()` & `usePermissions()` initialize and synchronize session state with `/api/v1/auth/me` and automatically handle 401 refresh/expiry.
- `ProtectedRoute`, `RoleGuard`, and `PermissionGuard` protect `/admin/*`, `/employee/*`, `/employee/payments`, `/admin/employees`, `/admin/reports`, `/admin/audit`, and `/admin/settings`.
- `/unauthorized` renders a 403 Unauthorized Access screen (`src/routes/unauthorized.tsx`).
- `src/lib/access.ts` uses deny-by-default payment access (`canViewPayments` requires `user.canViewPayments === true` for employees).
