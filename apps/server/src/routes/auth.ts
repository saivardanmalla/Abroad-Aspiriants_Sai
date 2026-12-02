import crypto from "node:crypto";
import { Router, type Response } from "express";
import { z } from "zod";
import { recordAuditEvent } from "../audit.ts";
import { config } from "../config.ts";
import { query, queryOne } from "../db/client.ts";
import { requireAuth } from "../middleware/auth.ts";
import {
  createAccessToken,
  createRefreshToken,
  generateCsrfToken,
  hashToken,
  verifyJwt,
  verifyPassword,
} from "../security.ts";

export const authRouter = Router();

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
  organization_slug: z.string().optional(),
});

function setAuthCookies(
  res: Response,
  tokens: { accessToken: string; refreshToken: string; csrfToken: string },
) {
  res.cookie("aa_access_token", tokens.accessToken, {
    httpOnly: true,
    secure: config.cookieSecure,
    sameSite: config.cookieSameSite,
    maxAge: config.accessTokenMinutes * 60 * 1000,
    path: "/",
  });
  res.cookie("aa_refresh_token", tokens.refreshToken, {
    httpOnly: true,
    secure: config.cookieSecure,
    sameSite: config.cookieSameSite,
    maxAge: config.refreshTokenDays * 86400 * 1000,
    path: "/api/v1/auth",
  });
  res.cookie("aa_csrf_token", tokens.csrfToken, {
    httpOnly: false,
    secure: config.cookieSecure,
    sameSite: config.cookieSameSite,
    maxAge: config.refreshTokenDays * 86400 * 1000,
    path: "/",
  });
}

async function loadAccess(userId: string, isSuperAdmin: boolean) {
  const roleRows = await query<{ name: string }>(
    `SELECT r.name FROM roles r JOIN user_roles ur ON ur.role_id = r.id WHERE ur.user_id = $1`,
    [userId],
  );
  const roles = roleRows.map((r) => r.name);
  if (isSuperAdmin && !roles.includes("super_admin")) roles.push("super_admin");

  const permRows = await query<{ code: string }>(
    `SELECT p.code FROM permissions p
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
    roles,
    permissions: permRows.map((p) => p.code),
    employeeId: emp?.id ?? null,
  };
}

authRouter.post("/login", async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.flatten() });
    return;
  }

  const { email, password, organization_slug } = parsed.data;
  let user: {
    id: string;
    organization_id: string;
    branch_id: string | null;
    email: string;
    full_name: string;
    password_hash: string;
    is_super_admin: boolean;
    mfa_enabled: boolean;
  } | null = null;

  if (organization_slug) {
    user = await queryOne(
      `SELECT u.id, u.organization_id, u.branch_id, u.email, u.full_name, u.password_hash, u.is_super_admin, u.mfa_enabled
       FROM users u JOIN organizations o ON o.id = u.organization_id
       WHERE u.email = $1 AND o.slug = $2 AND u.is_active = TRUE`,
      [email.toLowerCase(), organization_slug],
    );
  } else {
    user = await queryOne(
      `SELECT id, organization_id, branch_id, email, full_name, password_hash, is_super_admin, mfa_enabled
       FROM users WHERE email = $1 AND is_active = TRUE`,
      [email.toLowerCase()],
    );
  }

  if (!user || !verifyPassword(password, user.password_hash)) {
    res.status(401).json({ detail: "Invalid credentials" });
    return;
  }

  const access = await loadAccess(user.id, user.is_super_admin);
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

  await query(
    `INSERT INTO refresh_sessions (id, organization_id, user_id, token_hash, token_family, user_agent, ip_address, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      sessionId,
      user.organization_id,
      user.id,
      hashToken(refreshToken),
      tokenFamily,
      req.headers["user-agent"] ?? null,
      req.ip ?? null,
      expiresAt.toISOString(),
    ],
  );
  await query(`UPDATE users SET last_login_at = NOW() WHERE id = $1`, [user.id]);
  await recordAuditEvent({
    organizationId: user.organization_id,
    actorId: user.id,
    actorEmail: user.email,
    action: "auth.login",
    resourceType: "user",
    resourceId: user.id,
    ipAddress: req.ip,
  });

  setAuthCookies(res, { accessToken, refreshToken, csrfToken });
  res.json({
    access_token: accessToken,
    token_type: "bearer",
    csrf_token: csrfToken,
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
  });
});

authRouter.post("/refresh", async (req, res) => {
  const refreshCookie = req.cookies?.aa_refresh_token;
  if (!refreshCookie) {
    res.status(401).json({ detail: "Missing refresh token" });
    return;
  }

  let payload: Awaited<ReturnType<typeof verifyJwt>>;
  try {
    payload = await verifyJwt(refreshCookie, "refresh");
  } catch {
    res.status(401).json({ detail: "Invalid refresh token" });
    return;
  }

  const digest = hashToken(refreshCookie);
  const existing = await queryOne<{
    id: string;
    organization_id: string;
    user_id: string;
    token_family: string;
    expires_at: string;
    revoked_at: string | null;
  }>(`SELECT * FROM refresh_sessions WHERE token_hash = $1`, [digest]);

  if (!existing || existing.revoked_at) {
    if (payload.fam) {
      await query(
        `UPDATE refresh_sessions SET revoked_at = NOW() WHERE token_family = $1 AND revoked_at IS NULL`,
        [String(payload.fam)],
      );
    }
    res.status(401).json({ detail: "Refresh token reuse detected" });
    return;
  }

  if (new Date(existing.expires_at).getTime() < Date.now()) {
    res.status(401).json({ detail: "Refresh session expired" });
    return;
  }

  const user = await queryOne<{
    id: string;
    organization_id: string;
    branch_id: string | null;
    email: string;
    full_name: string;
    is_super_admin: boolean;
    mfa_enabled: boolean;
  }>(`SELECT * FROM users WHERE id = $1 AND is_active = TRUE`, [existing.user_id]);

  if (!user) {
    res.status(401).json({ detail: "User inactive" });
    return;
  }

  await query(`UPDATE refresh_sessions SET revoked_at = NOW() WHERE id = $1`, [existing.id]);

  const access = await loadAccess(user.id, user.is_super_admin);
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

  await query(
    `INSERT INTO refresh_sessions (id, organization_id, user_id, token_hash, token_family, user_agent, ip_address, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      newSessionId,
      user.organization_id,
      user.id,
      hashToken(newRefresh),
      existing.token_family,
      req.headers["user-agent"] ?? null,
      req.ip ?? null,
      expiresAt.toISOString(),
    ],
  );

  setAuthCookies(res, { accessToken: newAccess, refreshToken: newRefresh, csrfToken });
  res.json({
    access_token: newAccess,
    token_type: "bearer",
    csrf_token: csrfToken,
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
  });
});

authRouter.post("/logout", requireAuth, async (req, res) => {
  const p = req.principal!;
  await query(
    `UPDATE refresh_sessions SET revoked_at = NOW() WHERE id = $1 AND revoked_at IS NULL`,
    [p.sessionId],
  );
  await recordAuditEvent({
    organizationId: p.organizationId,
    actorId: p.userId,
    actorEmail: p.email,
    action: "auth.logout",
    resourceType: "user",
    resourceId: p.userId,
    ipAddress: req.ip,
  });
  res.clearCookie("aa_access_token", { path: "/" });
  res.clearCookie("aa_refresh_token", { path: "/api/v1/auth" });
  res.clearCookie("aa_csrf_token", { path: "/" });
  res.json({ status: "logged_out" });
});

authRouter.get("/me", requireAuth, (req, res) => {
  const p = req.principal!;
  res.json({
    id: p.userId,
    organization_id: p.organizationId,
    branch_id: p.branchId,
    email: p.email,
    full_name: p.fullName,
    roles: [...p.roles].sort(),
    permissions: [...p.permissions].sort(),
    employee_id: p.employeeId,
  });
});
