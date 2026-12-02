import type { NextFunction, Request, Response } from "express";
import { query, queryOne } from "../db/client.ts";
import { hashToken, verifyCsrfToken, verifyJwt } from "../security.ts";

export interface Principal {
  userId: string;
  organizationId: string;
  branchId: string | null;
  email: string;
  fullName: string;
  roles: Set<string>;
  permissions: Set<string>;
  sessionId: string;
  employeeId: string | null;
  isAdmin: boolean;
  isCounselorOnly: boolean;
}

declare module "express-serve-static-core" {
  interface Request {
    principal?: Principal;
    portalToken?: {
      id: string;
      organization_id: string;
      student_id: string;
      scopes: string[];
    };
  }
}

export async function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const authHeader = req.headers.authorization;
  let token: string | undefined;
  let usedCookie = false;

  if (authHeader && authHeader.toLowerCase().startsWith("bearer ")) {
    token = authHeader.slice(7).trim();
  } else if (req.cookies?.aa_access_token) {
    token = req.cookies.aa_access_token;
    usedCookie = true;
  }

  if (!token) {
    res.status(401).json({ detail: "Authentication required" });
    return;
  }

  let payload: Awaited<ReturnType<typeof verifyJwt>>;
  try {
    payload = await verifyJwt(token, "access");
  } catch {
    res.status(401).json({ detail: "Invalid or expired access token" });
    return;
  }

  const sessionId = String(payload.sid || "");
  if (usedCookie && ["POST", "PUT", "PATCH", "DELETE"].includes(req.method)) {
    const csrfHeader = req.headers["x-csrf-token"];
    if (typeof csrfHeader !== "string" || !verifyCsrfToken(csrfHeader, sessionId)) {
      res.status(403).json({ detail: "Invalid or missing CSRF token" });
      return;
    }
  }

  const user = await queryOne<{
    id: string;
    organization_id: string;
    branch_id: string | null;
    email: string;
    full_name: string;
    is_super_admin: boolean;
  }>(
    `SELECT id, organization_id, branch_id, email, full_name, is_super_admin
     FROM users WHERE id = $1 AND is_active = TRUE`,
    [payload.sub],
  );

  if (!user) {
    res.status(401).json({ detail: "User not found or inactive" });
    return;
  }

  const roleRows = await query<{ name: string }>(
    `SELECT r.name FROM roles r
     JOIN user_roles ur ON ur.role_id = r.id
     WHERE ur.user_id = $1`,
    [user.id],
  );
  const roles = new Set(roleRows.map((r) => r.name));
  if (user.is_super_admin) roles.add("super_admin");

  const permRows = await query<{ code: string }>(
    `SELECT p.code FROM permissions p
     JOIN role_permissions rp ON rp.permission_id = p.id
     JOIN user_roles ur ON ur.role_id = rp.role_id
     WHERE ur.user_id = $1`,
    [user.id],
  );
  const permissions = new Set(permRows.map((p) => p.code));

  const emp = await queryOne<{ id: string }>(
    `SELECT id FROM employees WHERE user_id = $1 AND is_active = TRUE`,
    [user.id],
  );

  const isAdmin = user.is_super_admin || roles.has("admin") || roles.has("super_admin");
  const isCounselorOnly = !isAdmin && (roles.has("employee") || roles.has("counselor"));

  req.principal = {
    userId: user.id,
    organizationId: user.organization_id,
    branchId: user.branch_id,
    email: user.email,
    fullName: user.full_name,
    roles,
    permissions,
    sessionId,
    employeeId: emp?.id ?? null,
    isAdmin,
    isCounselorOnly,
  };
  next();
}

export function requireRoles(...allowed: string[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const p = req.principal;
    if (!p) {
      res.status(401).json({ detail: "Authentication required" });
      return;
    }
    if (p.isAdmin || allowed.some((r) => p.roles.has(r))) {
      next();
      return;
    }
    res.status(403).json({ detail: "Insufficient role permissions" });
  };
}

export async function requirePortalToken(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const rawParam = req.params.token;
  const rawToken = Array.isArray(rawParam) ? rawParam[0] : rawParam;
  if (!rawToken) {
    res.status(401).json({ detail: "Missing portal token" });
    return;
  }
  const digest = hashToken(rawToken);
  const rec = await queryOne<{
    id: string;
    organization_id: string;
    student_id: string;
    scopes: string[];
    expires_at: string;
    revoked_at: string | null;
  }>(
    `SELECT id, organization_id, student_id, scopes, expires_at, revoked_at
     FROM student_access_tokens WHERE token_hash = $1`,
    [digest],
  );
  if (!rec || rec.revoked_at) {
    res.status(401).json({ detail: "Invalid or revoked portal token" });
    return;
  }
  if (new Date(rec.expires_at).getTime() < Date.now()) {
    res.status(401).json({ detail: "Portal token expired" });
    return;
  }
  await query(`UPDATE student_access_tokens SET last_used_at = NOW() WHERE id = $1`, [rec.id]);
  req.portalToken = {
    id: rec.id,
    organization_id: rec.organization_id,
    student_id: rec.student_id,
    scopes: Array.isArray(rec.scopes) ? rec.scopes : [],
  };
  next();
}
