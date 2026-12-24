import type { NextFunction, Request, Response } from "express";
import type { PermissionCode } from "@abroad-aspirants/shared";
import { COLLECTIONS, getCollection } from "../repositories/db.js";
import { auditContextFromReq, recordAuditEvent } from "../services/audit.service.js";
import { loadUserAccess } from "../services/auth.service.js";
import { hashToken, verifyCsrfToken, verifyJwt } from "../utils/crypto.js";
import { ForbiddenError, NotFoundError, UnauthorizedError } from "../utils/errors.js";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUuid(v: unknown): v is string {
  return typeof v === "string" && UUID_RE.test(v);
}

/**
 * Verify JWT + active MongoDB session + active user + CSRF (for cookie mutations).
 * Attaches authoritative `req.principal` loaded from MongoDB (deny-by-default).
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

      const [sessionsCol, usersCol] = await Promise.all([
        getCollection<{
          id: string;
          user_id: string;
          expires_at: Date | string;
          revoked_at: Date | string | null;
        }>(COLLECTIONS.sessions),
        getCollection<{
          id: string;
          organization_id: string;
          branch_id: string | null;
          email: string;
          full_name: string;
          is_active: boolean;
          deactivated_at: Date | string | null;
          is_super_admin: boolean;
          locked_until: Date | string | null;
        }>(COLLECTIONS.users),
      ]);

      const [session, user] = await Promise.all([
        sessionsCol.findOne({ id: sessionId, user_id: userId }, { projection: { _id: 0 } }),
        usersCol.findOne({ id: userId }, { projection: { _id: 0 } }),
      ]);

      if (!session || session.revoked_at) {
        throw new UnauthorizedError("Session has been revoked");
      }
      if (new Date(session.expires_at).getTime() <= Date.now()) {
        throw new UnauthorizedError("Session expired");
      }
      if (!user || !user.is_active || user.deactivated_at) {
        throw new UnauthorizedError("User account is inactive or not found");
      }
      if (user.locked_until && new Date(user.locked_until).getTime() > Date.now()) {
        throw new UnauthorizedError("Account is temporarily locked");
      }

      const access = await loadUserAccess(user.id, user.is_super_admin);
      const roles = new Set(access.roles);
      const permissions = new Set<string>(access.permissions);

      const isAdmin = user.is_super_admin || roles.has("admin") || roles.has("super_admin");
      const isCounselorOnly = !isAdmin && (roles.has("employee") || roles.has("counselor"));

      // Touch session last_seen_at non-blockingly
      void sessionsCol
        .updateOne({ id: session.id }, { $set: { last_seen_at: new Date(), updated_at: new Date() } })
        .catch(() => undefined);

      req.principal = {
        userId: user.id,
        organizationId: user.organization_id,
        branchId: user.branch_id,
        email: user.email,
        fullName: user.full_name,
        roles,
        permissions,
        sessionId: session.id,
        employeeId: access.employeeId,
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
  const [studentsCol, assignmentsCol] = await Promise.all([
    getCollection<{ id: string; assigned_counselor_id: string | null }>(COLLECTIONS.students),
    getCollection(COLLECTIONS.studentAssignments),
  ]);

  const student = await studentsCol.findOne(
    { id: studentId, organization_id: organizationId, is_archived: false },
    { projection: { _id: 0, id: 1, assigned_counselor_id: 1 } },
  );
  if (!student) return false;
  if (student.assigned_counselor_id === employeeId) return true;

  const assignment = await assignmentsCol.findOne({
    student_id: studentId,
    employee_id: employeeId,
    is_active: true,
  });
  return Boolean(assignment);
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

      const studentsCol = await getCollection<{ id: string }>(COLLECTIONS.students);
      const student = await studentsCol.findOne(
        { id: studentId, organization_id: p.organizationId, is_archived: false },
        { projection: { _id: 0, id: 1 } },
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

      const appsCol = await getCollection<{
        id: string;
        student_id: string;
        assigned_counselor_id: string | null;
      }>(COLLECTIONS.applications);
      const appRow = await appsCol.findOne(
        { id: appId, organization_id: p.organizationId },
        { projection: { _id: 0, id: 1, student_id: 1, assigned_counselor_id: 1 } },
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

      const docsCol = await getCollection<{ id: string; student_id: string }>(COLLECTIONS.documents);
      const docRow = await docsCol.findOne(
        { id: docId, organization_id: p.organizationId, is_archived: false },
        { projection: { _id: 0, id: 1, student_id: 1 } },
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

      const paymentsCol = await getCollection<{ id: string; student_id: string }>(
        COLLECTIONS.payments,
      );
      const payRow = await paymentsCol.findOne(
        { id: paymentId, organization_id: p.organizationId },
        { projection: { _id: 0, id: 1, student_id: 1 } },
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
      const tokensCol = await getCollection<{
        id: string;
        organization_id: string;
        student_id: string;
        allowed_categories: string[];
        scopes: string[];
        max_uploads: number;
        uploads_count: number;
        expires_at: Date | string;
        revoked_at: Date | string | null;
      }>(COLLECTIONS.documentUploadTokens);

      const rec = await tokensCol.findOne(
        { token_hash: digest },
        { projection: { _id: 0 }, readPreference: "primary" },
      );
      if (!rec) {
        console.info(
          JSON.stringify({
            event: "portal.validate",
            request_id: req.requestId ?? null,
            outcome: "not_found",
            found: false,
          }),
        );
        throw new UnauthorizedError("Invalid or revoked upload portal token");
      }
      if (rec.revoked_at) {
        console.info(
          JSON.stringify({
            event: "portal.validate",
            request_id: req.requestId ?? null,
            token_id: rec.id,
            outcome: "revoked",
            found: true,
            revoked: true,
          }),
        );
        throw new UnauthorizedError("Invalid or revoked upload portal token");
      }
      if (new Date(rec.expires_at).getTime() <= Date.now()) {
        console.info(
          JSON.stringify({
            event: "portal.validate",
            request_id: req.requestId ?? null,
            token_id: rec.id,
            outcome: "expired",
            found: true,
            revoked: false,
            expired: true,
          }),
        );
        throw new UnauthorizedError("Upload portal token expired");
      }

      const now = new Date();
      await tokensCol.updateOne(
        { id: rec.id },
        { $set: { last_used_at: now, updated_at: now } },
      );

      req.portalToken = {
        id: rec.id,
        organizationId: rec.organization_id,
        studentId: rec.student_id,
        allowedCategories: Array.isArray(rec.allowed_categories) ? rec.allowed_categories : [],
        scopes: Array.isArray(rec.scopes) ? rec.scopes : [],
        maxUploads: Number(rec.max_uploads),
        uploadsCount: Number(rec.uploads_count),
        expiresAt: new Date(rec.expires_at).toISOString(),
      };
      next();
    } catch (err) {
      next(err);
    }
  };
}
