import type { NextFunction, Request, Response } from "express";
import type { PermissionCode } from "@abroad-aspirants/shared";
import { query, queryOne } from "../repositories/db.js";
import { auditContextFromReq, recordAuditEvent } from "../services/audit.service.js";
import { hashToken, verifyCsrfToken, verifyJwt } from "../utils/crypto.js";
import { ForbiddenError, NotFoundError, UnauthorizedError } from "../utils/errors.js";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUuid(v: unknown): v is string {
  return typeof v === "string" && UUID_RE.test(v);
}

/**
 * Verify JWT + active PostgreSQL session + active user + CSRF (for cookie mutations).
 * Attaches authoritative `req.principal` loaded from PostgreSQL (deny-by-default).
 */
export function authenticate() {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      const authHeader = req.headers.authorization;
      let token: string | undefined;
      let usedCookie = false;

      if (authHeader && authHeader.toLowerCase().startsWith("bearer ")) {
        token = authHeader.slice(7).trim();
      } else if (typeof req.cookies?.aa_access_token === "string") {
        token = req.cookies.aa_access_token;
        usedCookie = true;
      }

      if (!token) {
        throw new UnauthorizedError("Authentication required");
      }

      let payload: Awaited<ReturnType<typeof verifyJwt>>;
      try {
        payload = await verifyJwt(token, "access");
      } catch {
        throw new UnauthorizedError("Invalid or expired access token");
      }

      const sessionId = String(payload.sid || "");
      const userId = String(payload.sub || "");
      if (!isUuid(sessionId) || !isUuid(userId)) {
        throw new UnauthorizedError("Malformed session token");
      }

      if (usedCookie && ["POST", "PUT", "PATCH", "DELETE"].includes(req.method)) {
        const csrfHeader = req.headers["x-csrf-token"];
        if (typeof csrfHeader !== "string" || !verifyCsrfToken(csrfHeader, sessionId)) {
          throw new ForbiddenError("Invalid or missing CSRF token");
        }
      }

      // Enforce server-side session revocation & expiration + load user & employee in one round-trip
      const authRow = await queryOne<{
        session_id: string;
        expires_at: string;
        revoked_at: string | null;
        user_id: string;
        organization_id: string;
        branch_id: string | null;
        email: string;
        full_name: string;
        is_active: boolean;
        deactivated_at: string | null;
        is_super_admin: boolean;
        locked_until: string | null;
        employee_id: string | null;
      }>(
        `SELECT s.id AS session_id,
                s.expires_at,
                s.revoked_at,
                u.id AS user_id,
                u.organization_id,
                u.branch_id,
                u.email,
                u.full_name,
                u.is_active,
                u.deactivated_at,
                u.is_super_admin,
                u.locked_until,
                e.id AS employee_id
         FROM sessions s
         JOIN users u ON u.id = s.user_id
         LEFT JOIN employees e ON e.user_id = u.id AND e.is_active = TRUE
         WHERE s.id = $1 AND s.user_id = $2`,
        [sessionId, userId],
      );

      if (!authRow || authRow.revoked_at) {
        throw new UnauthorizedError("Session has been revoked");
      }
      if (new Date(authRow.expires_at).getTime() <= Date.now()) {
        throw new UnauthorizedError("Session expired");
      }
      if (!authRow.is_active || authRow.deactivated_at) {
        throw new UnauthorizedError("User account is inactive or not found");
      }
      if (authRow.locked_until && new Date(authRow.locked_until).getTime() > Date.now()) {
        throw new UnauthorizedError("Account is temporarily locked");
      }

      const [roleRows, permRows] = await Promise.all([
        query<{ name: string }>(
          `SELECT r.name
           FROM roles r
           JOIN user_roles ur ON ur.role_id = r.id
           WHERE ur.user_id = $1`,
          [authRow.user_id],
        ),
        query<{ code: string }>(
          `SELECT DISTINCT p.code
           FROM permissions p
           JOIN role_permissions rp ON rp.permission_id = p.id
           JOIN user_roles ur ON ur.role_id = rp.role_id
           WHERE ur.user_id = $1`,
          [authRow.user_id],
        ),
      ]);

      const roles = new Set(roleRows.map((r) => r.name));
      if (authRow.is_super_admin) roles.add("super_admin");
      const permissions = new Set<string>(permRows.map((p) => p.code));

      const isAdmin = authRow.is_super_admin || roles.has("admin") || roles.has("super_admin");
      const isCounselorOnly = !isAdmin && (roles.has("employee") || roles.has("counselor"));

      // Touch session last_seen_at non-blockingly
      void query(`UPDATE sessions SET last_seen_at = NOW(), updated_at = NOW() WHERE id = $1`, [
        authRow.session_id,
      ]).catch(() => undefined);

      req.principal = {
        userId: authRow.user_id,
        organizationId: authRow.organization_id,
        branchId: authRow.branch_id,
        email: authRow.email,
        fullName: authRow.full_name,
        roles,
        permissions,
        sessionId: authRow.session_id,
        employeeId: authRow.employee_id ?? null,
        isAdmin,
        isCounselorOnly,
      };
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function authorizeRole(...allowedRoles: string[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const p = req.principal;
    if (!p) {
      next(new UnauthorizedError());
      return;
    }
    if (p.isAdmin || allowedRoles.some((r) => p.roles.has(r))) {
      next();
      return;
    }
    void recordAuditEvent({
      ...auditContextFromReq(req),
      action: "security.unauthorized_role",
      resourceType: "route",
      resourceId: req.originalUrl,
      metadata: { requiredRoles: allowedRoles },
    });
    next(new ForbiddenError("Insufficient role privileges"));
  };
}

export function authorizePermission(...requiredPermissions: PermissionCode[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const p = req.principal;
    if (!p) {
      next(new UnauthorizedError());
      return;
    }
    if (p.isAdmin) {
      next();
      return;
    }
    const hasAll = requiredPermissions.every((perm) => p.permissions.has(perm));
    if (hasAll) {
      next();
      return;
    }
    void recordAuditEvent({
      ...auditContextFromReq(req),
      action: "security.unauthorized_permission",
      resourceType: "route",
      resourceId: req.originalUrl,
      metadata: { requiredPermissions },
    });
    next(new ForbiddenError("Missing required permission"));
  };
}

async function isEmployeeAssignedToStudent(
  organizationId: string,
  studentId: string,
  employeeId: string | null,
): Promise<boolean> {
  if (!employeeId) return false;
  const row = await queryOne<{ id: string }>(
    `SELECT s.id
     FROM students s
     LEFT JOIN student_assignments sa
       ON sa.student_id = s.id AND sa.is_active = TRUE
     WHERE s.id = $1
       AND s.organization_id = $2
       AND s.is_archived = FALSE
       AND (s.assigned_counselor_id = $3 OR sa.employee_id = $3)`,
    [studentId, organizationId, employeeId],
  );
  return Boolean(row);
}

/**
 * Record-level authorization for student endpoints (`/students/:id`, `/portal-tokens`, `/eligibility/evaluate/:studentId`).
 */
export function authorizeStudentAccess(
  paramOrBodyField = "id",
  source: "params" | "body" = "params",
) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      const p = req.principal;
      if (!p) throw new UnauthorizedError();

      const rawId =
        source === "params"
          ? req.params[paramOrBodyField]
          : (req.body as Record<string, unknown> | undefined)?.[paramOrBodyField];
      const studentId = Array.isArray(rawId) ? rawId[0] : String(rawId || "");
      if (!isUuid(studentId)) throw new NotFoundError("Student not found");

      const student = await queryOne<{ id: string }>(
        `SELECT id FROM students WHERE id = $1 AND organization_id = $2 AND is_archived = FALSE`,
        [studentId, p.organizationId],
      );
      if (!student) throw new NotFoundError("Student not found");

      if (p.isAdmin) {
        next();
        return;
      }

      const assigned = await isEmployeeAssignedToStudent(p.organizationId, studentId, p.employeeId);
      if (!assigned) {
        await recordAuditEvent({
          ...auditContextFromReq(req),
          action: "security.idor_blocked",
          resourceType: "student",
          resourceId: studentId,
        });
        throw new ForbiddenError("You are not assigned to this student");
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function authorizeApplicationAccess(paramName = "id") {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      const p = req.principal;
      if (!p) throw new UnauthorizedError();

      const rawId = req.params[paramName];
      const appId = Array.isArray(rawId) ? rawId[0] : String(rawId || "");
      if (!isUuid(appId)) throw new NotFoundError("Application not found");

      const appRow = await queryOne<{
        id: string;
        student_id: string;
        assigned_counselor_id: string | null;
      }>(
        `SELECT id, student_id, assigned_counselor_id
         FROM applications WHERE id = $1 AND organization_id = $2`,
        [appId, p.organizationId],
      );
      if (!appRow) throw new NotFoundError("Application not found");

      if (p.isAdmin) {
        next();
        return;
      }

      const isAssigned =
        (p.employeeId && appRow.assigned_counselor_id === p.employeeId) ||
        (await isEmployeeAssignedToStudent(p.organizationId, appRow.student_id, p.employeeId));
      if (!isAssigned) {
        await recordAuditEvent({
          ...auditContextFromReq(req),
          action: "security.idor_blocked",
          resourceType: "application",
          resourceId: appId,
        });
        throw new ForbiddenError("You are not assigned to this application");
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function authorizeDocumentAccess(paramName = "documentId") {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      const p = req.principal;
      if (!p) throw new UnauthorizedError();

      const rawId = req.params[paramName];
      const docId = Array.isArray(rawId) ? rawId[0] : String(rawId || "");
      if (!isUuid(docId)) throw new NotFoundError("Document not found");

      const docRow = await queryOne<{ id: string; student_id: string }>(
        `SELECT id, student_id FROM documents WHERE id = $1 AND organization_id = $2 AND is_archived = FALSE`,
        [docId, p.organizationId],
      );
      if (!docRow) throw new NotFoundError("Document not found");

      if (p.isAdmin) {
        next();
        return;
      }

      const assigned = await isEmployeeAssignedToStudent(
        p.organizationId,
        docRow.student_id,
        p.employeeId,
      );
      if (!assigned) {
        await recordAuditEvent({
          ...auditContextFromReq(req),
          action: "security.idor_blocked",
          resourceType: "document",
          resourceId: docId,
        });
        throw new ForbiddenError("You do not have access to this student's document");
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function authorizePaymentAccess(paramName = "id") {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      const p = req.principal;
      if (!p) throw new UnauthorizedError();

      const rawId = req.params[paramName];
      const paymentId = Array.isArray(rawId) ? rawId[0] : String(rawId || "");
      if (!isUuid(paymentId)) throw new NotFoundError("Payment not found");

      const payRow = await queryOne<{ id: string; student_id: string }>(
        `SELECT id, student_id FROM payments WHERE id = $1 AND organization_id = $2`,
        [paymentId, p.organizationId],
      );
      if (!payRow) throw new NotFoundError("Payment not found");

      if (p.isAdmin) {
        next();
        return;
      }

      if (!p.permissions.has("payments.read")) {
        throw new ForbiddenError("Missing payment access permission");
      }

      const assigned = await isEmployeeAssignedToStudent(
        p.organizationId,
        payRow.student_id,
        p.employeeId,
      );
      if (!assigned) {
        await recordAuditEvent({
          ...auditContextFromReq(req),
          action: "security.idor_blocked",
          resourceType: "payment",
          resourceId: paymentId,
        });
        throw new ForbiddenError("You are not assigned to this student's payment record");
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function validateUploadToken() {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      const rawParam = req.params.token;
      const rawToken = Array.isArray(rawParam) ? rawParam[0] : rawParam;
      if (!rawToken || rawToken.length < 16) {
        throw new UnauthorizedError("Missing or malformed upload portal token");
      }
      const digest = hashToken(rawToken);
      const rec = await queryOne<{
        id: string;
        organization_id: string;
        student_id: string;
        allowed_categories: string[];
        scopes: string[];
        max_uploads: number;
        uploads_count: number;
        expires_at: string;
        revoked_at: string | null;
      }>(
        `SELECT id, organization_id, student_id, allowed_categories, scopes,
                max_uploads, uploads_count, expires_at, revoked_at
         FROM document_upload_tokens WHERE token_hash = $1`,
        [digest],
      );

      if (!rec || rec.revoked_at) {
        throw new UnauthorizedError("Invalid or revoked upload portal token");
      }
      if (new Date(rec.expires_at).getTime() <= Date.now()) {
        throw new UnauthorizedError("Upload portal token expired");
      }

      await query(
        `UPDATE document_upload_tokens SET last_used_at = NOW(), updated_at = NOW() WHERE id = $1`,
        [rec.id],
      );

      req.portalToken = {
        id: rec.id,
        organizationId: rec.organization_id,
        studentId: rec.student_id,
        allowedCategories: Array.isArray(rec.allowed_categories) ? rec.allowed_categories : [],
        scopes: Array.isArray(rec.scopes) ? rec.scopes : [],
        maxUploads: Number(rec.max_uploads),
        uploadsCount: Number(rec.uploads_count),
      };
      next();
    } catch (err) {
      next(err);
    }
  };
}
