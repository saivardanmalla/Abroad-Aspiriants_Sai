# Authentication Architecture — Abroad Aspirants CRM

## 1. Overview

The consolidated backend (`backend/src/services/auth.service.ts`) implements server-side PostgreSQL sessions paired with short-lived access JWTs, rotating refresh tokens, HMAC-bound CSRF protection, bcrypt password hashing, account lockout protection, password reset & password rotation, and optional TOTP 2FA.

---

## 2. Authentication Flow

```mermaid
sequenceDiagram
  participant Client as React Frontend (src/)
  participant API as Express 5 Backend (backend/)
  participant DB as PostgreSQL (sessions, users, login_attempts)

  Client->>API: POST /api/v1/auth/login (email, password, optional totp_code)
  API->>DB: Lookup active, unlocked user
  API->>API: Verify bcrypt password (+ TOTP if mfa_enabled)
  API->>DB: Record login_attempts + reset failed_login_attempts
  API->>DB: INSERT INTO sessions (id, token_hash, refresh_token_hash, token_family, csrf_secret_hash)
  API-->>Client: Set-Cookie: aa_access_token (HttpOnly), aa_refresh_token (HttpOnly), aa_csrf_token
  Client->>API: POST /api/v1/students (Cookie + X-CSRF-Token)
  API->>DB: Verify active session in sessions WHERE revoked_at IS NULL AND expires_at > NOW()
  API->>API: Verify HMAC CSRF token bound to sessionId
  API-->>Client: 201 Created
```

---

## 3. Security Controls Implemented

1. **Password Hashing (`backend/src/utils/crypto.ts`)**
   - Uses `bcryptjs` (`12` salt rounds in dev/prod, `4` in test) for all new passwords and password changes/resets.
   - Retains timing-safe verification of legacy `scrypt$...` hashes so existing user records continue authenticating without forced resets.
2. **Server-Side Sessions (`sessions` table)**
   - Every login and token rotation inserts a row in PostgreSQL `sessions` (`id`, `user_id`, `token_hash`, `refresh_token_hash`, `token_family`, `csrf_secret_hash`, `expires_at`, `revoked_at`, `revocation_reason`).
   - `authenticate()` verifies the session row is active (`revoked_at IS NULL` and `expires_at > NOW()`) on every request, ensuring `/logout`, `/logout-all`, password changes, and account deactivation take effect immediately even before JWT expiry.
3. **Refresh Token Rotation & Reuse Detection**
   - `POST /api/v1/auth/refresh` rotates the session and invalidates the previous refresh token.
   - Presenting an already-revoked refresh token revokes the entire `token_family`.
4. **Cookie & CSRF Protection**
   - `aa_access_token`: `HttpOnly`, `SameSite=Lax`, `Secure` in production, `Path=/`.
   - `aa_refresh_token`: `HttpOnly`, `SameSite=Lax`, `Secure` in production, `Path=/api/v1/auth`.
   - `aa_csrf_token`: HMAC-SHA256 bound to `sessionId`, verified via `X-CSRF-Token` on all state-changing cookie requests (`POST`, `PUT`, `PATCH`, `DELETE`, including `/refresh` and `/logout`).
5. **Brute-Force & Lockout Protection (`login_attempts`)**
   - Records every login attempt with email, IP, user-agent, and failure reason.
   - Locks accounts after `MAX_FAILED_LOGIN_ATTEMPTS` (default `5`) for `ACCOUNT_LOCKOUT_MINUTES` (default `15`), recoverable via admin reactivation or password reset.
6. **Password Reset, Password Change & 2FA**
   - `POST /api/v1/auth/change-password` and `POST /api/v1/auth/password-reset/confirm` revoke all active sessions for that user.
   - Optional RFC 6238 TOTP 2FA via `/api/v1/auth/2fa/setup`, `/2fa/verify`, and `/2fa/disable`.
