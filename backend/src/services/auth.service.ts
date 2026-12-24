import crypto from "node:crypto";
import type { Response } from "express";
import { env } from "../config/env.js";
import { COLLECTIONS, getCollection, stripIds } from "../repositories/db.js";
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

// Short-lived in-memory access cache (sessions & user active/locked status are ALWAYS checked
// fresh in MongoDB on every request; this cache is also invalidated immediately on any role,
// permission, status, or employee deletion mutation).
const PERM_CATALOG_TTL_MS = 5 * 60_000;
const USER_ACCESS_TTL_MS = 15_000;
let permCatalogCache: { expiresAt: number; map: Map<string, string> } | null = null;
const userAccessCache = new Map<
  string,
  { expiresAt: number; value: { roles: string[]; permissions: string[]; employeeId: string | null } }
>();

export function invalidateUserAccessCache(userId?: string): void {
  if (userId) {
    userAccessCache.delete(userId);
  } else {
    userAccessCache.clear();
  }
}

export async function loadUserAccess(userId: string, isSuperAdmin: boolean) {
  const nowMs = Date.now();
  const cached = userAccessCache.get(userId);
  if (cached && cached.expiresAt > nowMs) {
    if (isSuperAdmin && !cached.value.roles.includes("super_admin")) {
      return {
        ...cached.value,
        roles: [...cached.value.roles, "super_admin"].sort(),
      };
    }
    return cached.value;
  }

  const [userRolesCol, rolesCol, rolePermsCol, permsCol, employeesCol] = await Promise.all([
    getCollection<{ user_id: string; role_id: string }>(COLLECTIONS.userRoles),
    getCollection<{ id: string; name: string }>(COLLECTIONS.roles),
    getCollection<{ role_id: string; permission_id: string }>(COLLECTIONS.rolePermissions),
    getCollection<{ id: string; code: string }>(COLLECTIONS.permissions),
    getCollection<{ id: string; user_id: string; is_active: boolean }>(COLLECTIONS.employees),
  ]);

  const [userRoleRows, emp] = await Promise.all([
    userRolesCol.find({ user_id: userId }, { projection: { _id: 0, role_id: 1 } }).toArray(),
    employeesCol.findOne({ user_id: userId, is_active: true }, { projection: { _id: 0, id: 1 } }),
  ]);
  const roleIds = userRoleRows.map((ur) => ur.role_id);

  const needPermCatalog = !permCatalogCache || permCatalogCache.expiresAt <= nowMs;
  const [roleRows, rolePermRows, freshPermRows] = await Promise.all([
    roleIds.length > 0
      ? rolesCol.find({ id: { $in: roleIds } }, { projection: { _id: 0, id: 1, name: 1 } }).toArray()
      : Promise.resolve([]),
    roleIds.length > 0
      ? rolePermsCol
          .find({ role_id: { $in: roleIds } }, { projection: { _id: 0, permission_id: 1 } })
          .toArray()
      : Promise.resolve([]),
    needPermCatalog
      ? permsCol.find({}, { projection: { _id: 0, id: 1, code: 1 } }).toArray()
      : Promise.resolve(null),
  ]);

  if (freshPermRows) {
    permCatalogCache = {
      expiresAt: nowMs + PERM_CATALOG_TTL_MS,
      map: new Map(freshPermRows.map((p) => [p.id, p.code])),
    };
  }
  const permMap = permCatalogCache?.map ?? new Map<string, string>();

  const roles = roleRows.map((r) => r.name);
  if (isSuperAdmin && !roles.includes("super_admin")) {
    roles.push("super_admin");
  }

  const permCodes = new Set<string>();
  for (const rp of rolePermRows) {
    const code = permMap.get(rp.permission_id);
    if (code) permCodes.add(code);
  }

  const value = {
    roles: roles.sort(),
    permissions: [...permCodes].sort(),
    employeeId: emp?.id ?? null,
  };
  userAccessCache.set(userId, { expiresAt: nowMs + USER_ACCESS_TTL_MS, value });
  return value;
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
  const col = await getCollection(COLLECTIONS.loginAttempts);
  await col.insertOne({
    id: crypto.randomUUID(),
    organization_id: input.organizationId ?? null,
    user_id: input.userId ?? null,
    email: input.email.toLowerCase(),
    ip_address: input.ipAddress ?? null,
    user_agent: input.userAgent ? input.userAgent.slice(0, 255) : null,
    success: input.success,
    failure_reason: input.failureReason ?? null,
    attempted_at: new Date(),
  });
}

interface UserDoc {
  id: string;
  organization_id: string;
  branch_id: string | null;
  email: string;
  full_name: string;
  password_hash: string;
  is_active: boolean;
  deactivated_at: Date | string | null;
  is_super_admin: boolean;
  mfa_enabled: boolean;
  mfa_secret: string | null;
  failed_login_attempts: number;
  locked_until: Date | string | null;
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
  const usersCol = await getCollection<UserDoc>(COLLECTIONS.users);

  let user: UserDoc | null = null;
  if (input.organizationSlug) {
    const orgsCol = await getCollection<{ id: string; slug: string }>(COLLECTIONS.organizations);
    const org = await orgsCol.findOne({ slug: input.organizationSlug });
    if (org) {
      user = await usersCol.findOne(
        { email: normalizedEmail, organization_id: org.id },
        { projection: { _id: 0 } },
      );
    }
  } else {
    user = await usersCol.findOne({ email: normalizedEmail }, { projection: { _id: 0 } });
  }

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
      ? new Date(Date.now() + env.ACCOUNT_LOCKOUT_MINUTES * 60 * 1000)
      : null;

    await usersCol.updateOne(
      { id: user.id },
      {
        $set: {
          failed_login_attempts: nextAttempts,
          locked_until: lockUntil,
          updated_at: new Date(),
        },
      },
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

  const [{ token: refreshToken, expiresAt }, accessToken] = await Promise.all([
    createRefreshToken({
      userId: user.id,
      organizationId: user.organization_id,
      sessionId,
      tokenFamily,
    }),
    createAccessToken({
      userId: user.id,
      organizationId: user.organization_id,
      roles: access.roles,
      permissions: access.permissions,
      sessionId,
    }),
  ]);
  const csrfToken = generateCsrfToken(sessionId);

  const now = new Date();
  const sessionsCol = await getCollection(COLLECTIONS.sessions);
  const needsRehash =
    user.password_hash.startsWith("$2a$12$") || user.password_hash.startsWith("$2b$12$");
  const nextPasswordHash = needsRehash ? await hashPassword(input.password) : undefined;

  await Promise.all([
    usersCol.updateOne(
      { id: user.id },
      {
        $set: {
          failed_login_attempts: 0,
          locked_until: null,
          last_login_at: now,
          updated_at: now,
          ...(nextPasswordHash ? { password_hash: nextPasswordHash } : {}),
        },
      },
    ),
    sessionsCol.insertOne({
      id: sessionId,
      organization_id: user.organization_id,
      user_id: user.id,
      token_hash: hashToken(accessToken),
      refresh_token_hash: hashToken(refreshToken),
      token_family: tokenFamily,
      csrf_secret_hash: hashToken(csrfToken),
      ip_address: input.ipAddress ?? null,
      user_agent: input.userAgent ? input.userAgent.slice(0, 255) : null,
      last_seen_at: now,
      expires_at: expiresAt,
      revoked_at: null,
      revocation_reason: null,
      created_at: now,
      updated_at: now,
    }),
    recordLoginAttempt({
      organizationId: user.organization_id,
      userId: user.id,
      email: normalizedEmail,
      ipAddress: input.ipAddress,
      userAgent: input.userAgent,
      success: true,
    }),
    recordAuditEvent({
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
    }),
  ]);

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
  const sessionsCol = await getCollection<{
    id: string;
    organization_id: string;
    user_id: string;
    token_family: string;
    expires_at: Date | string;
    revoked_at: Date | string | null;
  }>(COLLECTIONS.sessions);

  const existing = await sessionsCol.findOne(
    { refresh_token_hash: digest },
    { projection: { _id: 0 } },
  );

  if (!existing || existing.revoked_at) {
    if (payload.fam) {
      await sessionsCol.updateMany(
        { token_family: String(payload.fam), revoked_at: null },
        {
          $set: {
            revoked_at: new Date(),
            revocation_reason: "refresh_token_reuse",
            updated_at: new Date(),
          },
        },
      );
    }
    throw new UnauthorizedError("Refresh token revoked or reused");
  }

  if (new Date(existing.expires_at).getTime() <= Date.now()) {
    throw new UnauthorizedError("Refresh session expired");
  }

  const usersCol = await getCollection<UserDoc>(COLLECTIONS.users);
  const user = await usersCol.findOne(
    { id: existing.user_id, is_active: true, deactivated_at: null },
    { projection: { _id: 0 } },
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

  const now = new Date();
  await sessionsCol.updateOne(
    { id: existing.id },
    { $set: { revoked_at: now, revocation_reason: "rotated", updated_at: now } },
  );
  await sessionsCol.insertOne({
    id: newSessionId,
    organization_id: user.organization_id,
    user_id: user.id,
    token_hash: hashToken(newAccess),
    refresh_token_hash: hashToken(newRefresh),
    token_family: existing.token_family,
    csrf_secret_hash: hashToken(csrfToken),
    ip_address: input.ipAddress ?? null,
    user_agent: input.userAgent ? input.userAgent.slice(0, 255) : null,
    last_seen_at: now,
    expires_at: expiresAt,
    revoked_at: null,
    revocation_reason: null,
    created_at: now,
    updated_at: now,
  } as never);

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
  const sessionsCol = await getCollection(COLLECTIONS.sessions);
  const now = new Date();
  await sessionsCol.updateOne(
    { id: sessionId, user_id: userId, revoked_at: null },
    { $set: { revoked_at: now, revocation_reason: reason, updated_at: now } },
  );
}

export async function revokeAllUserSessions(userId: string, reason = "security_rotation") {
  const sessionsCol = await getCollection(COLLECTIONS.sessions);
  const now = new Date();
  await sessionsCol.updateMany(
    { user_id: userId, revoked_at: null },
    { $set: { revoked_at: now, revocation_reason: reason, updated_at: now } },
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
  const usersCol = await getCollection<UserDoc>(COLLECTIONS.users);
  const user = await usersCol.findOne(
    { id: input.userId, organization_id: input.organizationId },
    { projection: { _id: 0 } },
  );
  if (!user) throw new NotFoundError("User not found");

  const valid = await verifyPassword(input.currentPassword, user.password_hash);
  if (!valid) {
    throw new UnauthorizedError("Current password is incorrect");
  }

  const newHash = await hashPassword(input.newPassword);
  const now = new Date();
  await usersCol.updateOne(
    { id: user.id },
    { $set: { password_hash: newHash, password_changed_at: now, updated_at: now } },
  );
  await revokeAllUserSessions(user.id, "password_changed");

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
  const usersCol = await getCollection<UserDoc>(COLLECTIONS.users);

  let user: UserDoc | null = null;
  if (input.organizationSlug) {
    const orgsCol = await getCollection<{ id: string; slug: string }>(COLLECTIONS.organizations);
    const org = await orgsCol.findOne({ slug: input.organizationSlug });
    if (org) {
      user = await usersCol.findOne(
        { email: normalizedEmail, organization_id: org.id, is_active: true },
        { projection: { _id: 0 } },
      );
    }
  } else {
    user = await usersCol.findOne(
      { email: normalizedEmail, is_active: true },
      { projection: { _id: 0 } },
    );
  }

  if (!user) {
    return { issued: false as const };
  }

  const rawToken = generateOpaqueToken(32);
  const expiresAt = new Date(Date.now() + 30 * 60 * 1000);
  const resetCol = await getCollection(COLLECTIONS.passwordResetTokens);
  await resetCol.insertOne({
    id: crypto.randomUUID(),
    organization_id: user.organization_id,
    user_id: user.id,
    token_hash: hashToken(rawToken),
    expires_at: expiresAt,
    used_at: null,
    created_by_ip: input.ipAddress ?? null,
    created_at: new Date(),
  });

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
  const resetCol = await getCollection<{
    id: string;
    organization_id: string;
    user_id: string;
    expires_at: Date | string;
    used_at: Date | string | null;
  }>(COLLECTIONS.passwordResetTokens);

  const rec = await resetCol.findOne({ token_hash: digest }, { projection: { _id: 0 } });
  if (!rec || rec.used_at || new Date(rec.expires_at).getTime() <= Date.now()) {
    throw new BadRequestError("Invalid or expired password reset token");
  }

  const newHash = await hashPassword(input.newPassword);
  const now = new Date();
  await resetCol.updateOne({ id: rec.id }, { $set: { used_at: now } });

  const usersCol = await getCollection(COLLECTIONS.users);
  await usersCol.updateOne(
    { id: rec.user_id },
    {
      $set: {
        password_hash: newHash,
        password_changed_at: now,
        failed_login_attempts: 0,
        locked_until: null,
        updated_at: now,
      },
    },
  );
  await revokeAllUserSessions(rec.user_id, "password_reset");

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
  const usersCol = await getCollection(COLLECTIONS.users);
  await usersCol.updateOne({ id: userId }, { $set: { mfa_secret: secret, updated_at: new Date() } });
  return {
    secret,
    otpauth_uri: buildTotpUri(email, secret),
  };
}

export async function verifyAndEnableTotp(userId: string, code: string) {
  const usersCol = await getCollection<UserDoc>(COLLECTIONS.users);
  const user = await usersCol.findOne({ id: userId }, { projection: { _id: 0 } });
  if (!user?.mfa_secret || !verifyTotpCode(user.mfa_secret, code)) {
    throw new BadRequestError("Invalid 2FA verification code");
  }
  await usersCol.updateOne(
    { id: userId },
    { $set: { mfa_enabled: true, updated_at: new Date() } },
  );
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
  const usersCol = await getCollection<UserDoc>(COLLECTIONS.users);
  const user = await usersCol.findOne({ id: userId }, { projection: { _id: 0 } });
  await usersCol.updateOne(
    { id: userId },
    { $set: { mfa_enabled: false, mfa_secret: null, updated_at: new Date() } },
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
  const sessionsCol = await getCollection(COLLECTIONS.sessions);
  const rows = await sessionsCol
    .find(
      { user_id: userId },
      {
        projection: {
          _id: 0,
          id: 1,
          ip_address: 1,
          user_agent: 1,
          last_seen_at: 1,
          expires_at: 1,
          revoked_at: 1,
          revocation_reason: 1,
          created_at: 1,
        },
      },
    )
    .sort({ created_at: -1 })
    .limit(25)
    .toArray();
  return stripIds(rows);
}
