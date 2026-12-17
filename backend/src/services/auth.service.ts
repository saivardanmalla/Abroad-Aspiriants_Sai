import crypto from "node:crypto";
import type { Response } from "express";
import { env } from "../config/env.js";
import { query, queryOne, withTransaction } from "../repositories/db.js";
import {
  buildTotpUri,
  createAccessToken,
  createRefreshToken,
  generateCsrfToken,
  generateOpaqueToken,
  generateTotpSecret,
  hashPassword,
  hashToken,
  verifyCsrfToken,
  verifyJwt,
  verifyPassword,
  verifyTotpCode,
} from "../utils/crypto.js";
import {
  BadRequestError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
} from "../utils/errors.js";
import { recordAuditEvent } from "./audit.service.js";

export function setAuthCookies(
  res: Response,
  tokens: { accessToken: string; refreshToken: string; csrfToken: string },
) {
  res.cookie("aa_access_token", tokens.accessToken, {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: env.COOKIE_SAMESITE,
    maxAge: env.ACCESS_TOKEN_MINUTES * 60 * 1000,
    path: "/",
  });
  res.cookie("aa_refresh_token", tokens.refreshToken, {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: env.COOKIE_SAMESITE,
    maxAge: env.REFRESH_TOKEN_DAYS * 86400 * 1000,
    path: "/api/v1/auth",
  });
  res.cookie("aa_csrf_token", tokens.csrfToken, {
    httpOnly: false,
    secure: env.COOKIE_SECURE,
    sameSite: env.COOKIE_SAMESITE,
    maxAge: env.REFRESH_TOKEN_DAYS * 86400 * 1000,
    path: "/",
  });
}

export function clearAuthCookies(res: Response) {
  res.clearCookie("aa_access_token", { path: "/" });
  res.clearCookie("aa_refresh_token", { path: "/api/v1/auth" });
  res.clearCookie("aa_csrf_token", { path: "/" });
}

export async function loadUserAccess(userId: string, isSuperAdmin: boolean) {
  const roleRows = await query<{ name: string }>(
    `SELECT r.name FROM roles r
     JOIN user_roles ur ON ur.role_id = r.id
     WHERE ur.user_id = $1`,
    [userId],
  );
  const roles = roleRows.map((r) => r.name);
  if (isSuperAdmin && !roles.includes("super_admin")) {
    roles.push("super_admin");
  }

  const permRows = await query<{ code: string }>(
    `SELECT DISTINCT p.code FROM permissions p
     JOIN role_permissions rp ON rp.permission_id = p.id
     JOIN user_roles ur ON ur.role_id = rp.role_id
     WHERE ur.user_id = $1`,
    [userId],
  );
  const emp = await queryOne<{ id: string }>(
    `SELECT id FROM employees WHERE user_id = $1 AND is_active = TRUE`,
    [userId],
  );

  return {
    roles: roles.sort(),
    permissions: permRows.map((p) => p.code).sort(),
    employeeId: emp?.id ?? null,
  };
}

async function recordLoginAttempt(input: {
  organizationId?: string | null;
  userId?: string | null;
  email: string;
  ipAddress?: string | null;
  userAgent?: string | null;
  success: boolean;
  failureReason?: string | null;
}) {
  await query(
    `INSERT INTO login_attempts (id, organization_id, user_id, email, ip_address, user_agent, success, failure_reason)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      crypto.randomUUID(),
      input.organizationId ?? null,
      input.userId ?? null,
      input.email.toLowerCase(),
      input.ipAddress ?? null,
      input.userAgent ? input.userAgent.slice(0, 255) : null,
      input.success,
      input.failureReason ?? null,
    ],
  );
}

export async function loginWithPassword(input: {
  email: string;
  password: string;
  organizationSlug?: string;
  totpCode?: string;
  ipAddress?: string;
  userAgent?: string;
  requestId?: string;
}) {
  const normalizedEmail = input.email.toLowerCase();
  const user = input.organizationSlug
    ? await queryOne<{
        id: string;
        organization_id: string;
        branch_id: string | null;
        email: string;
        full_name: string;
        password_hash: string;
        is_active: boolean;
        deactivated_at: string | null;
        is_super_admin: boolean;
        mfa_enabled: boolean;
        mfa_secret: string | null;
        failed_login_attempts: number;
        locked_until: string | null;
      }>(
        `SELECT u.id, u.organization_id, u.branch_id, u.email, u.full_name, u.password_hash,
                u.is_active, u.deactivated_at, u.is_super_admin, u.mfa_enabled, u.mfa_secret,
                u.failed_login_attempts, u.locked_until
         FROM users u
         JOIN organizations o ON o.id = u.organization_id
         WHERE u.email = $1 AND o.slug = $2`,
        [normalizedEmail, input.organizationSlug],
      )
    : await queryOne<{
        id: string;
        organization_id: string;
        branch_id: string | null;
        email: string;
        full_name: string;
        password_hash: string;
        is_active: boolean;
        deactivated_at: string | null;
        is_super_admin: boolean;
        mfa_enabled: boolean;
        mfa_secret: string | null;
        failed_login_attempts: number;
        locked_until: string | null;
      }>(
        `SELECT id, organization_id, branch_id, email, full_name, password_hash,
                is_active, deactivated_at, is_super_admin, mfa_enabled, mfa_secret,
                failed_login_attempts, locked_until
         FROM users
         WHERE email = $1`,
        [normalizedEmail],
      );

  if (!user) {
    await recordLoginAttempt({
      email: normalizedEmail,
      ipAddress: input.ipAddress,
      userAgent: input.userAgent,
      success: false,
      failureReason: "unknown_email",
    });
    throw new UnauthorizedError("Invalid credentials");
  }

  if (!user.is_active || user.deactivated_at) {
    await recordLoginAttempt({
      organizationId: user.organization_id,
      userId: user.id,
      email: normalizedEmail,
      ipAddress: input.ipAddress,
      userAgent: input.userAgent,
      success: false,
      failureReason: "account_disabled",
    });
    await recordAuditEvent({
      organizationId: user.organization_id,
      actorId: user.id,
      actorEmail: user.email,
      action: "auth.login_blocked_disabled",
      resourceType: "user",
      resourceId: user.id,
      requestId: input.requestId,
      ipAddress: input.ipAddress,
      userAgent: input.userAgent,
    });
    throw new ForbiddenError("Account is disabled");
  }

  if (user.locked_until && new Date(user.locked_until).getTime() > Date.now()) {
    await recordLoginAttempt({
      organizationId: user.organization_id,
      userId: user.id,
      email: normalizedEmail,
      ipAddress: input.ipAddress,
      userAgent: input.userAgent,
      success: false,
      failureReason: "account_locked",
    });
    throw new ForbiddenError("Account is temporarily locked due to failed login attempts");
  }

  const validPass = await verifyPassword(input.password, user.password_hash);
  if (!validPass) {
    const nextAttempts = Number(user.failed_login_attempts || 0) + 1;
    const shouldLock = nextAttempts >= env.MAX_FAILED_LOGIN_ATTEMPTS;
    const lockUntil = shouldLock
      ? new Date(Date.now() + env.ACCOUNT_LOCKOUT_MINUTES * 60 * 1000).toISOString()
      : null;

    await query(
      `UPDATE users
       SET failed_login_attempts = $1,
           locked_until = $2,
           updated_at = NOW()
       WHERE id = $3`,
      [nextAttempts, lockUntil, user.id],
    );
    await recordLoginAttempt({
      organizationId: user.organization_id,
      userId: user.id,
      email: normalizedEmail,
      ipAddress: input.ipAddress,
      userAgent: input.userAgent,
      success: false,
      failureReason: shouldLock ? "lockout_triggered" : "invalid_password",
    });
    await recordAuditEvent({
      organizationId: user.organization_id,
      actorId: user.id,
      actorEmail: user.email,
      action: shouldLock ? "auth.account_locked" : "auth.login_failed",
      resourceType: "user",
      resourceId: user.id,
      requestId: input.requestId,
      ipAddress: input.ipAddress,
      userAgent: input.userAgent,
      metadata: { failed_attempts: nextAttempts },
    });
    throw new UnauthorizedError("Invalid credentials");
  }

  if (user.mfa_enabled) {
    if (!input.totpCode || !user.mfa_secret || !verifyTotpCode(user.mfa_secret, input.totpCode)) {
      await recordLoginAttempt({
        organizationId: user.organization_id,
        userId: user.id,
        email: normalizedEmail,
        ipAddress: input.ipAddress,
        userAgent: input.userAgent,
        success: false,
        failureReason: "invalid_mfa",
      });
      throw new UnauthorizedError("Valid 2FA authentication code required");
    }
  }

  const access = await loadUserAccess(user.id, user.is_super_admin);
  const sessionId = crypto.randomUUID();
  const tokenFamily = crypto.randomUUID();

  const { token: refreshToken, expiresAt } = await createRefreshToken({
    userId: user.id,
    organizationId: user.organization_id,
    sessionId,
    tokenFamily,
  });
  const accessToken = await createAccessToken({
    userId: user.id,
    organizationId: user.organization_id,
    roles: access.roles,
    permissions: access.permissions,
    sessionId,
  });
  const csrfToken = generateCsrfToken(sessionId);

  await withTransaction(async (tx) => {
    await tx.query(
      `UPDATE users
       SET failed_login_attempts = 0,
           locked_until = NULL,
           last_login_at = NOW(),
           updated_at = NOW()
       WHERE id = $1`,
      [user.id],
    );
    await tx.query(
      `INSERT INTO sessions (
         id, organization_id, user_id, token_hash, refresh_token_hash,
         token_family, csrf_secret_hash, ip_address, user_agent, expires_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        sessionId,
        user.organization_id,
        user.id,
        hashToken(accessToken),
        hashToken(refreshToken),
        tokenFamily,
        hashToken(csrfToken),
        input.ipAddress ?? null,
        input.userAgent ? input.userAgent.slice(0, 255) : null,
        expiresAt.toISOString(),
      ],
    );
  });

  await recordLoginAttempt({
    organizationId: user.organization_id,
    userId: user.id,
    email: normalizedEmail,
    ipAddress: input.ipAddress,
    userAgent: input.userAgent,
    success: true,
  });
  await recordAuditEvent({
    organizationId: user.organization_id,
    actorId: user.id,
    actorEmail: user.email,
    actorRole: access.roles.join(",") || "user",
    action: "auth.login",
    resourceType: "session",
    resourceId: sessionId,
    requestId: input.requestId,
    ipAddress: input.ipAddress,
    userAgent: input.userAgent,
  });

  return {
    accessToken,
    refreshToken,
    csrfToken,
    user: {
      id: user.id,
      organization_id: user.organization_id,
      branch_id: user.branch_id,
      email: user.email,
      full_name: user.full_name,
      roles: access.roles,
      permissions: access.permissions,
      mfa_enabled: user.mfa_enabled,
      employee_id: access.employeeId,
    },
  };
}

export async function rotateRefreshSession(input: {
  refreshToken: string;
  csrfHeader?: string;
  requireCsrf: boolean;
  ipAddress?: string;
  userAgent?: string;
  requestId?: string;
}) {
  let payload: Awaited<ReturnType<typeof verifyJwt>>;
  try {
    payload = await verifyJwt(input.refreshToken, "refresh");
  } catch {
    throw new UnauthorizedError("Invalid refresh token");
  }

  const sessionId = String(payload.sid || "");
  if (input.requireCsrf) {
    if (!input.csrfHeader || !verifyCsrfToken(input.csrfHeader, sessionId)) {
      throw new ForbiddenError("Invalid or missing CSRF token");
    }
  }

  const digest = hashToken(input.refreshToken);
  const existing = await queryOne<{
    id: string;
    organization_id: string;
    user_id: string;
    token_family: string;
    expires_at: string;
    revoked_at: string | null;
  }>(
    `SELECT id, organization_id, user_id, token_family, expires_at, revoked_at FROM sessions WHERE refresh_token_hash = $1`,
    [digest],
  );

  if (!existing || existing.revoked_at) {
    if (payload.fam) {
      await query(
        `UPDATE sessions SET revoked_at = NOW(), revocation_reason = 'refresh_token_reuse', updated_at = NOW()
         WHERE token_family = $1 AND revoked_at IS NULL`,
        [String(payload.fam)],
      );
    }
    throw new UnauthorizedError("Refresh token revoked or reused");
  }

  if (new Date(existing.expires_at).getTime() <= Date.now()) {
    throw new UnauthorizedError("Refresh session expired");
  }

  const user = await queryOne<{
    id: string;
    organization_id: string;
    branch_id: string | null;
    email: string;
    full_name: string;
    is_super_admin: boolean;
    mfa_enabled: boolean;
  }>(
    `SELECT id, organization_id, branch_id, email, full_name, is_super_admin, mfa_enabled
     FROM users WHERE id = $1 AND is_active = TRUE AND deactivated_at IS NULL`,
    [existing.user_id],
  );
  if (!user) {
    throw new UnauthorizedError("User inactive");
  }

  const access = await loadUserAccess(user.id, user.is_super_admin);
  const newSessionId = crypto.randomUUID();
  const { token: newRefresh, expiresAt } = await createRefreshToken({
    userId: user.id,
    organizationId: user.organization_id,
    sessionId: newSessionId,
    tokenFamily: existing.token_family,
  });
  const newAccess = await createAccessToken({
    userId: user.id,
    organizationId: user.organization_id,
    roles: access.roles,
    permissions: access.permissions,
    sessionId: newSessionId,
  });
  const csrfToken = generateCsrfToken(newSessionId);

  await withTransaction(async (tx) => {
    await tx.query(
      `UPDATE sessions SET revoked_at = NOW(), revocation_reason = 'rotated', updated_at = NOW() WHERE id = $1`,
      [existing.id],
    );
    await tx.query(
      `INSERT INTO sessions (
         id, organization_id, user_id, token_hash, refresh_token_hash,
         token_family, csrf_secret_hash, ip_address, user_agent, expires_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        newSessionId,
        user.organization_id,
        user.id,
        hashToken(newAccess),
        hashToken(newRefresh),
        existing.token_family,
        hashToken(csrfToken),
        input.ipAddress ?? null,
        input.userAgent ? input.userAgent.slice(0, 255) : null,
        expiresAt.toISOString(),
      ],
    );
  });

  return {
    accessToken: newAccess,
    refreshToken: newRefresh,
    csrfToken,
    user: {
      id: user.id,
      organization_id: user.organization_id,
      branch_id: user.branch_id,
      email: user.email,
      full_name: user.full_name,
      roles: access.roles,
      permissions: access.permissions,
      mfa_enabled: user.mfa_enabled,
      employee_id: access.employeeId,
    },
  };
}

export async function revokeSessionById(sessionId: string, userId: string, reason = "logout") {
  await query(
    `UPDATE sessions SET revoked_at = NOW(), revocation_reason = $3, updated_at = NOW()
     WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL`,
    [sessionId, userId, reason],
  );
}

export async function revokeAllUserSessions(userId: string, reason = "security_rotation") {
  await query(
    `UPDATE sessions SET revoked_at = NOW(), revocation_reason = $2, updated_at = NOW()
     WHERE user_id = $1 AND revoked_at IS NULL`,
    [userId, reason],
  );
}

export async function changeUserPassword(input: {
  userId: string;
  organizationId: string;
  currentPassword: string;
  newPassword: string;
  ipAddress?: string;
  userAgent?: string;
  requestId?: string;
}) {
  const user = await queryOne<{ id: string; email: string; password_hash: string }>(
    `SELECT id, email, password_hash FROM users WHERE id = $1 AND organization_id = $2`,
    [input.userId, input.organizationId],
  );
  if (!user) throw new NotFoundError("User not found");

  const valid = await verifyPassword(input.currentPassword, user.password_hash);
  if (!valid) {
    throw new UnauthorizedError("Current password is incorrect");
  }

  const newHash = await hashPassword(input.newPassword);
  await withTransaction(async (tx) => {
    await tx.query(
      `UPDATE users SET password_hash = $1, password_changed_at = NOW(), updated_at = NOW() WHERE id = $2`,
      [newHash, user.id],
    );
    await tx.query(
      `UPDATE sessions SET revoked_at = NOW(), revocation_reason = 'password_changed', updated_at = NOW()
       WHERE user_id = $1 AND revoked_at IS NULL`,
      [user.id],
    );
  });

  await recordAuditEvent({
    organizationId: input.organizationId,
    actorId: user.id,
    actorEmail: user.email,
    action: "auth.password_changed",
    resourceType: "user",
    resourceId: user.id,
    requestId: input.requestId,
    ipAddress: input.ipAddress,
    userAgent: input.userAgent,
  });
}

export async function createPasswordResetToken(input: {
  email: string;
  organizationSlug?: string;
  ipAddress?: string;
  requestId?: string;
}) {
  const normalizedEmail = input.email.toLowerCase();
  const user = input.organizationSlug
    ? await queryOne<{ id: string; organization_id: string; email: string }>(
        `SELECT u.id, u.organization_id, u.email
         FROM users u JOIN organizations o ON o.id = u.organization_id
         WHERE u.email = $1 AND o.slug = $2 AND u.is_active = TRUE`,
        [normalizedEmail, input.organizationSlug],
      )
    : await queryOne<{ id: string; organization_id: string; email: string }>(
        `SELECT id, organization_id, email FROM users WHERE email = $1 AND is_active = TRUE`,
        [normalizedEmail],
      );

  if (!user) {
    // Prevent email enumeration
    return { issued: false as const };
  }

  const rawToken = generateOpaqueToken(32);
  const expiresAt = new Date(Date.now() + 30 * 60 * 1000);
  await query(
    `INSERT INTO password_reset_tokens (id, organization_id, user_id, token_hash, expires_at, created_by_ip)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [
      crypto.randomUUID(),
      user.organization_id,
      user.id,
      hashToken(rawToken),
      expiresAt.toISOString(),
      input.ipAddress ?? null,
    ],
  );

  await recordAuditEvent({
    organizationId: user.organization_id,
    actorId: user.id,
    actorEmail: user.email,
    action: "auth.password_reset_requested",
    resourceType: "user",
    resourceId: user.id,
    requestId: input.requestId,
    ipAddress: input.ipAddress,
  });

  return {
    issued: true as const,
    resetToken: rawToken,
    expiresAt: expiresAt.toISOString(),
  };
}

export async function confirmPasswordReset(input: {
  token: string;
  newPassword: string;
  ipAddress?: string;
  requestId?: string;
}) {
  const digest = hashToken(input.token);
  const rec = await queryOne<{
    id: string;
    organization_id: string;
    user_id: string;
    expires_at: string;
    used_at: string | null;
  }>(
    `SELECT id, organization_id, user_id, expires_at, used_at
     FROM password_reset_tokens WHERE token_hash = $1`,
    [digest],
  );

  if (!rec || rec.used_at || new Date(rec.expires_at).getTime() <= Date.now()) {
    throw new BadRequestError("Invalid or expired password reset token");
  }

  const newHash = await hashPassword(input.newPassword);
  await withTransaction(async (tx) => {
    await tx.query(`UPDATE password_reset_tokens SET used_at = NOW() WHERE id = $1`, [rec.id]);
    await tx.query(
      `UPDATE users
       SET password_hash = $1,
           password_changed_at = NOW(),
           failed_login_attempts = 0,
           locked_until = NULL,
           updated_at = NOW()
       WHERE id = $2`,
      [newHash, rec.user_id],
    );
    await tx.query(
      `UPDATE sessions SET revoked_at = NOW(), revocation_reason = 'password_reset', updated_at = NOW()
       WHERE user_id = $1 AND revoked_at IS NULL`,
      [rec.user_id],
    );
  });

  await recordAuditEvent({
    organizationId: rec.organization_id,
    actorId: rec.user_id,
    action: "auth.password_reset_completed",
    resourceType: "user",
    resourceId: rec.user_id,
    requestId: input.requestId,
    ipAddress: input.ipAddress,
  });
}

export async function initiateTotpSetup(userId: string, email: string) {
  const secret = generateTotpSecret();
  await query(`UPDATE users SET mfa_secret = $1, updated_at = NOW() WHERE id = $2`, [
    secret,
    userId,
  ]);
  return {
    secret,
    otpauth_uri: buildTotpUri(email, secret),
  };
}

export async function verifyAndEnableTotp(userId: string, code: string) {
  const user = await queryOne<{
    mfa_secret: string | null;
    organization_id: string;
    email: string;
  }>(`SELECT mfa_secret, organization_id, email FROM users WHERE id = $1`, [userId]);
  if (!user?.mfa_secret || !verifyTotpCode(user.mfa_secret, code)) {
    throw new BadRequestError("Invalid 2FA verification code");
  }
  await query(`UPDATE users SET mfa_enabled = TRUE, updated_at = NOW() WHERE id = $1`, [userId]);
  await recordAuditEvent({
    organizationId: user.organization_id,
    actorId: userId,
    actorEmail: user.email,
    action: "auth.mfa_enabled",
    resourceType: "user",
    resourceId: userId,
  });
}

export async function disableTotp(userId: string) {
  const user = await queryOne<{ organization_id: string; email: string }>(
    `SELECT organization_id, email FROM users WHERE id = $1`,
    [userId],
  );
  await query(
    `UPDATE users SET mfa_enabled = FALSE, mfa_secret = NULL, updated_at = NOW() WHERE id = $1`,
    [userId],
  );
  if (user) {
    await recordAuditEvent({
      organizationId: user.organization_id,
      actorId: userId,
      actorEmail: user.email,
      action: "auth.mfa_disabled",
      resourceType: "user",
      resourceId: userId,
    });
  }
}

export async function listUserSessions(userId: string) {
  return query(
    `SELECT id, ip_address, user_agent, last_seen_at, expires_at, revoked_at, revocation_reason, created_at
     FROM sessions
     WHERE user_id = $1
     ORDER BY created_at DESC
     LIMIT 25`,
    [userId],
  );
}
