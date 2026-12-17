import crypto from "node:crypto";
import { ALL_PERMISSIONS, DEFAULT_EMPLOYEE_PERMISSIONS } from "@abroad-aspirants/shared";
import { query, queryOne, withTransaction } from "../repositories/db.js";
import type { Principal } from "../types/auth.js";
import { hashPassword } from "../utils/crypto.js";
import { BadRequestError, ConflictError, NotFoundError } from "../utils/errors.js";
import { recordAuditEvent } from "./audit.service.js";
import { revokeAllUserSessions } from "./auth.service.js";

const VALID_PERMISSION_SET = new Set<string>(ALL_PERMISSIONS);

export async function listEmployees(p: Principal) {
  return query(
    `SELECT e.id, e.user_id, e.employee_code, u.full_name, u.email,
            e.department, e.designation, e.phone, e.is_active,
            u.is_active AS user_is_active, u.locked_until, u.mfa_enabled,
            COALESCE(
              ARRAY(
                SELECT DISTINCT pm.code
                FROM permissions pm
                JOIN role_permissions rp ON rp.permission_id = pm.id
                JOIN user_roles ur ON ur.role_id = rp.role_id
                WHERE ur.user_id = u.id
                ORDER BY pm.code
              ),
              ARRAY[]::text[]
            ) AS permissions
     FROM employees e
     JOIN users u ON u.id = e.user_id
     WHERE e.organization_id = $1
     ORDER BY e.created_at DESC`,
    [p.organizationId],
  );
}

export async function createEmployeeWithAccess(
  p: Principal,
  input: {
    email: string;
    full_name: string;
    password: string;
    role: "admin" | "employee";
    department: string;
    designation: string;
    phone?: string;
    permissions?: string[];
  },
  meta: { requestId?: string; ipAddress?: string; userAgent?: string },
) {
  const email = input.email.toLowerCase();
  const existing = await queryOne<{ id: string }>(
    `SELECT id FROM users WHERE organization_id = $1 AND email = $2`,
    [p.organizationId, email],
  );
  if (existing) {
    throw new ConflictError("An account with this email already exists");
  }

  const requestedPerms =
    input.permissions ??
    (input.role === "admin" ? [...ALL_PERMISSIONS] : [...DEFAULT_EMPLOYEE_PERMISSIONS]);
  const invalid = requestedPerms.filter((code) => !VALID_PERMISSION_SET.has(code));
  if (invalid.length > 0) {
    throw new BadRequestError(`Unknown permission code(s): ${invalid.join(", ")}`);
  }

  const passHash = await hashPassword(input.password);
  const userId = crypto.randomUUID();
  const empId = crypto.randomUUID();
  const customRoleId = crypto.randomUUID();
  const empCode = `EMP-${userId.slice(0, 6).toUpperCase()}`;

  const emp = await withTransaction(async (tx) => {
    await tx.query(
      `INSERT INTO users (id, organization_id, branch_id, email, full_name, password_hash, is_super_admin)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        userId,
        p.organizationId,
        p.branchId,
        email,
        input.full_name,
        passHash,
        input.role === "admin",
      ],
    );

    const createdEmp = await tx.queryOne(
      `INSERT INTO employees (id, organization_id, user_id, branch_id, employee_code, department, designation, phone)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING *`,
      [
        empId,
        p.organizationId,
        userId,
        p.branchId,
        empCode,
        input.department,
        input.designation,
        input.phone ?? null,
      ],
    );

    // Ensure base role exists for this org
    let baseRole = await tx.queryOne<{ id: string }>(
      `SELECT id FROM roles WHERE organization_id = $1 AND name = $2`,
      [p.organizationId, input.role],
    );
    if (!baseRole) {
      const baseRoleId = crypto.randomUUID();
      baseRole = await tx.queryOne<{ id: string }>(
        `INSERT INTO roles (id, organization_id, name, description, is_system)
         VALUES ($1, $2, $3, $4, TRUE)
         RETURNING id`,
        [baseRoleId, p.organizationId, input.role, `${input.role} role`],
      );
    }

    await tx.query(
      `INSERT INTO user_roles (id, user_id, role_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
      [crypto.randomUUID(), userId, baseRole!.id],
    );

    // Per-employee custom permission role so permissions can be tuned independently
    const customRoleName = `emp_perms:${empId}`;
    await tx.query(
      `INSERT INTO roles (id, organization_id, name, description, is_system)
       VALUES ($1, $2, $3, $4, FALSE)`,
      [customRoleId, p.organizationId, customRoleName, `Granular permissions for ${email}`],
    );
    await tx.query(`INSERT INTO user_roles (id, user_id, role_id) VALUES ($1, $2, $3)`, [
      crypto.randomUUID(),
      userId,
      customRoleId,
    ]);

    if (requestedPerms.length > 0) {
      const permRows = await tx.query<{ id: string; code: string }>(
        `SELECT id, code FROM permissions WHERE code = ANY($1::text[])`,
        [requestedPerms],
      );
      for (const perm of permRows) {
        await tx.query(
          `INSERT INTO role_permissions (id, role_id, permission_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
          [crypto.randomUUID(), customRoleId, perm.id],
        );
      }
    }

    return createdEmp;
  }, p);

  await recordAuditEvent({
    organizationId: p.organizationId,
    actorId: p.userId,
    actorEmail: p.email,
    actorRole: [...p.roles].join(","),
    action: "employee.created",
    resourceType: "employee",
    resourceId: empId,
    requestId: meta.requestId,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
    changedFields: { email, role: input.role, permissions: requestedPerms },
  });

  return emp;
}

export async function updateEmployeePermissions(
  p: Principal,
  employeeId: string,
  permissions: string[],
  meta: { requestId?: string; ipAddress?: string; userAgent?: string },
) {
  const invalid = permissions.filter((code) => !VALID_PERMISSION_SET.has(code));
  if (invalid.length > 0) {
    throw new BadRequestError(`Unknown permission code(s): ${invalid.join(", ")}`);
  }

  const emp = await queryOne<{ id: string; user_id: string }>(
    `SELECT id, user_id FROM employees WHERE id = $1 AND organization_id = $2`,
    [employeeId, p.organizationId],
  );
  if (!emp) throw new NotFoundError("Employee not found");

  await withTransaction(async (tx) => {
    const customRoleName = `emp_perms:${emp.id}`;
    let role = await tx.queryOne<{ id: string }>(
      `SELECT id FROM roles WHERE organization_id = $1 AND name = $2`,
      [p.organizationId, customRoleName],
    );
    if (!role) {
      const newRoleId = crypto.randomUUID();
      role = await tx.queryOne<{ id: string }>(
        `INSERT INTO roles (id, organization_id, name, description, is_system)
         VALUES ($1, $2, $3, $4, FALSE) RETURNING id`,
        [
          newRoleId,
          p.organizationId,
          customRoleName,
          `Granular permissions for employee ${emp.id}`,
        ],
      );
      await tx.query(
        `INSERT INTO user_roles (id, user_id, role_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
        [crypto.randomUUID(), emp.user_id, role!.id],
      );
    }

    // Clear all custom & base role_permissions attached directly to this user's custom role
    await tx.query(`DELETE FROM role_permissions WHERE role_id = $1`, [role!.id]);

    // Ensure user isn't inheriting extra permissions from shared non-custom roles
    await tx.query(
      `DELETE FROM user_roles ur
       USING roles r
       WHERE ur.role_id = r.id
         AND ur.user_id = $1
         AND r.id <> $2
         AND EXISTS (SELECT 1 FROM role_permissions rp WHERE rp.role_id = r.id)`,
      [emp.user_id, role!.id],
    );

    if (permissions.length > 0) {
      const permRows = await tx.query<{ id: string }>(
        `SELECT id FROM permissions WHERE code = ANY($1::text[])`,
        [permissions],
      );
      for (const perm of permRows) {
        await tx.query(
          `INSERT INTO role_permissions (id, role_id, permission_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
          [crypto.randomUUID(), role!.id, perm.id],
        );
      }
    }
  }, p);

  await recordAuditEvent({
    organizationId: p.organizationId,
    actorId: p.userId,
    actorEmail: p.email,
    actorRole: [...p.roles].join(","),
    action: "employee.permissions_updated",
    resourceType: "employee",
    resourceId: employeeId,
    requestId: meta.requestId,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
    changedFields: { permissions },
  });

  return { employee_id: employeeId, permissions: [...permissions].sort() };
}

export async function setEmployeeActiveStatus(
  p: Principal,
  employeeId: string,
  active: boolean,
  meta: { requestId?: string; ipAddress?: string; userAgent?: string },
) {
  const emp = await queryOne<{ id: string; user_id: string }>(
    `SELECT id, user_id FROM employees WHERE id = $1 AND organization_id = $2`,
    [employeeId, p.organizationId],
  );
  if (!emp) throw new NotFoundError("Employee not found");
  if (!active && emp.user_id === p.userId) {
    throw new BadRequestError("Cannot deactivate your own account");
  }

  await withTransaction(async (tx) => {
    await tx.query(`UPDATE employees SET is_active = $1, updated_at = NOW() WHERE id = $2`, [
      active,
      emp.id,
    ]);
    await tx.query(
      `UPDATE users
       SET is_active = $1,
           deactivated_at = CASE WHEN $1 THEN NULL ELSE NOW() END,
           failed_login_attempts = CASE WHEN $1 THEN 0 ELSE failed_login_attempts END,
           locked_until = CASE WHEN $1 THEN NULL ELSE locked_until END,
           updated_at = NOW()
       WHERE id = $2`,
      [active, emp.user_id],
    );
  }, p);

  if (!active) {
    await revokeAllUserSessions(emp.user_id, "account_deactivated");
  }

  await recordAuditEvent({
    organizationId: p.organizationId,
    actorId: p.userId,
    actorEmail: p.email,
    actorRole: [...p.roles].join(","),
    action: active ? "employee.activated" : "employee.deactivated",
    resourceType: "employee",
    resourceId: employeeId,
    requestId: meta.requestId,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
    changedFields: { is_active: active },
  });

  return { employee_id: employeeId, is_active: active };
}
