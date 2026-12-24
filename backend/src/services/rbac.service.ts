import crypto from "node:crypto";
import { ALL_PERMISSIONS, DEFAULT_EMPLOYEE_PERMISSIONS } from "@abroad-aspirants/shared";
import { COLLECTIONS, getCollection, stripId } from "../repositories/db.js";
import type { Principal } from "../types/auth.js";
import { hashPassword } from "../utils/crypto.js";
import { BadRequestError, ConflictError, NotFoundError } from "../utils/errors.js";
import { recordAuditEvent } from "./audit.service.js";
import { invalidateUserAccessCache, revokeAllUserSessions } from "./auth.service.js";

const VALID_PERMISSION_SET = new Set<string>(ALL_PERMISSIONS);

export async function listEmployees(p: Principal) {
  const [employeesCol, usersCol, userRolesCol, rolePermsCol, permsCol] = await Promise.all([
    getCollection(COLLECTIONS.employees),
    getCollection(COLLECTIONS.users),
    getCollection<{ user_id: string; role_id: string }>(COLLECTIONS.userRoles),
    getCollection<{ role_id: string; permission_id: string }>(COLLECTIONS.rolePermissions),
    getCollection<{ id: string; code: string }>(COLLECTIONS.permissions),
  ]);

  const employees = await employeesCol
    .find({ organization_id: p.organizationId }, { projection: { _id: 0 } })
    .sort({ created_at: -1 })
    .toArray();
  if (employees.length === 0) return [];

  const userIds = employees.map((e) => String(e.user_id));
  const [users, userRoles, allPerms] = await Promise.all([
    usersCol.find({ id: { $in: userIds } }, { projection: { _id: 0 } }).toArray(),
    userRolesCol.find({ user_id: { $in: userIds } }).toArray(),
    permsCol.find({}, { projection: { _id: 0 } }).toArray(),
  ]);

  const roleIds = [...new Set(userRoles.map((ur) => ur.role_id))];
  const rolePerms =
    roleIds.length > 0 ? await rolePermsCol.find({ role_id: { $in: roleIds } }).toArray() : [];

  const userMap = new Map(users.map((u) => [String(u.id), u]));
  const permMap = new Map(allPerms.map((pm) => [pm.id, pm.code]));
  const rolePermMap = new Map<string, string[]>();
  for (const rp of rolePerms) {
    const code = permMap.get(rp.permission_id);
    if (!code) continue;
    const arr = rolePermMap.get(rp.role_id) ?? [];
    arr.push(code);
    rolePermMap.set(rp.role_id, arr);
  }
  const userRolesMap = new Map<string, string[]>();
  for (const ur of userRoles) {
    const arr = userRolesMap.get(ur.user_id) ?? [];
    arr.push(ur.role_id);
    userRolesMap.set(ur.user_id, arr);
  }

  return employees.map((e) => {
    const u = userMap.get(String(e.user_id));
    const rIds = userRolesMap.get(String(e.user_id)) ?? [];
    const perms = new Set<string>();
    for (const rId of rIds) {
      for (const code of rolePermMap.get(rId) ?? []) {
        perms.add(code);
      }
    }
    return {
      id: e.id,
      user_id: e.user_id,
      employee_code: e.employee_code,
      full_name: u?.full_name ?? null,
      email: u?.email ?? null,
      department: e.department,
      designation: e.designation,
      phone: e.phone ?? null,
      is_active: e.is_active,
      user_is_active: u?.is_active ?? false,
      locked_until: u?.locked_until ?? null,
      mfa_enabled: u?.mfa_enabled ?? false,
      permissions: [...perms].sort(),
    };
  });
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
  const usersCol = await getCollection(COLLECTIONS.users);
  const existing = await usersCol.findOne({ organization_id: p.organizationId, email });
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
  const now = new Date();

  const [employeesCol, rolesCol, userRolesCol, permsCol, rolePermsCol] = await Promise.all([
    getCollection(COLLECTIONS.employees),
    getCollection<{ id: string; organization_id: string; name: string }>(COLLECTIONS.roles),
    getCollection(COLLECTIONS.userRoles),
    getCollection<{ id: string; code: string }>(COLLECTIONS.permissions),
    getCollection(COLLECTIONS.rolePermissions),
  ]);

  await usersCol.insertOne({
    id: userId,
    organization_id: p.organizationId,
    branch_id: p.branchId,
    email,
    full_name: input.full_name,
    password_hash: passHash,
    is_active: true,
    is_super_admin: input.role === "admin",
    mfa_enabled: false,
    mfa_secret: null,
    failed_login_attempts: 0,
    locked_until: null,
    password_changed_at: null,
    deactivated_at: null,
    last_login_at: null,
    created_at: now,
    updated_at: now,
  });

  const empDoc = {
    id: empId,
    organization_id: p.organizationId,
    user_id: userId,
    branch_id: p.branchId,
    employee_code: empCode,
    department: input.department,
    designation: input.designation,
    phone: input.phone ?? null,
    max_active_students: 50,
    is_active: true,
    created_at: now,
    updated_at: now,
  };
  await employeesCol.insertOne({ ...empDoc });

  let baseRole: { id: string; organization_id: string; name: string } | null =
    await rolesCol.findOne(
      { organization_id: p.organizationId, name: input.role },
      { projection: { _id: 0 } },
    );
  if (!baseRole) {
    const baseRoleId = crypto.randomUUID();
    await rolesCol.insertOne({
      id: baseRoleId,
      organization_id: p.organizationId,
      name: input.role,
      description: `${input.role} role`,
      is_system: true,
      created_at: now,
      updated_at: now,
    } as never);
    baseRole = { id: baseRoleId, organization_id: p.organizationId, name: input.role };
  }

  await userRolesCol.updateOne(
    { user_id: userId, role_id: baseRole.id },
    { $setOnInsert: { id: crypto.randomUUID(), user_id: userId, role_id: baseRole.id } },
    { upsert: true },
  );

  const customRoleName = `emp_perms:${empId}`;
  await rolesCol.insertOne({
    id: customRoleId,
    organization_id: p.organizationId,
    name: customRoleName,
    description: `Granular permissions for ${email}`,
    is_system: false,
    created_at: now,
    updated_at: now,
  } as never);
  await userRolesCol.insertOne({
    id: crypto.randomUUID(),
    user_id: userId,
    role_id: customRoleId,
  });

  if (requestedPerms.length > 0) {
    const permRows = await permsCol.find({ code: { $in: requestedPerms } }).toArray();
    if (permRows.length > 0) {
      await rolePermsCol.insertMany(
        permRows.map((perm) => ({
          id: crypto.randomUUID(),
          role_id: customRoleId,
          permission_id: perm.id,
        })),
      );
    }
  }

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

  return stripId(empDoc);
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

  const [employeesCol, rolesCol, userRolesCol, rolePermsCol, permsCol] = await Promise.all([
    getCollection<{ id: string; user_id: string }>(COLLECTIONS.employees),
    getCollection<{ id: string; organization_id: string; name: string }>(COLLECTIONS.roles),
    getCollection<{ user_id: string; role_id: string }>(COLLECTIONS.userRoles),
    getCollection<{ role_id: string; permission_id: string }>(COLLECTIONS.rolePermissions),
    getCollection<{ id: string; code: string }>(COLLECTIONS.permissions),
  ]);

  const emp = await employeesCol.findOne(
    { id: employeeId, organization_id: p.organizationId },
    { projection: { _id: 0, id: 1, user_id: 1 } },
  );
  if (!emp) throw new NotFoundError("Employee not found");

  const customRoleName = `emp_perms:${emp.id}`;
  let role: { id: string; organization_id: string; name: string } | null =
    await rolesCol.findOne(
      { organization_id: p.organizationId, name: customRoleName },
      { projection: { _id: 0 } },
    );
  if (!role) {
    const newRoleId = crypto.randomUUID();
    const now = new Date();
    await rolesCol.insertOne({
      id: newRoleId,
      organization_id: p.organizationId,
      name: customRoleName,
      description: `Granular permissions for employee ${emp.id}`,
      is_system: false,
      created_at: now,
      updated_at: now,
    } as never);
    role = { id: newRoleId, organization_id: p.organizationId, name: customRoleName };
    await userRolesCol.updateOne(
      { user_id: emp.user_id, role_id: role.id },
      { $setOnInsert: { id: crypto.randomUUID(), user_id: emp.user_id, role_id: role.id } } as never,
      { upsert: true },
    );
  }

  // Clear permissions on custom role
  await rolePermsCol.deleteMany({ role_id: role.id });

  // Detach other roles that grant permissions so custom role is authoritative
  const existingUserRoles = await userRolesCol.find({ user_id: emp.user_id }).toArray();
  const otherRoleIds = existingUserRoles
    .map((ur) => ur.role_id)
    .filter((id) => id !== role!.id);
  if (otherRoleIds.length > 0) {
    const rolesWithPerms = await rolePermsCol.distinct("role_id", {
      role_id: { $in: otherRoleIds },
    });
    if (rolesWithPerms.length > 0) {
      await userRolesCol.deleteMany({
        user_id: emp.user_id,
        role_id: { $in: rolesWithPerms },
      });
    }
  }

  if (permissions.length > 0) {
    const permRows = await permsCol.find({ code: { $in: permissions } }).toArray();
    if (permRows.length > 0) {
      await rolePermsCol.insertMany(
        permRows.map((perm) => ({
          id: crypto.randomUUID(),
          role_id: role!.id,
          permission_id: perm.id,
        })) as never[],
      );
    }
  }

  invalidateUserAccessCache(emp.user_id);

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
  const [employeesCol, usersCol] = await Promise.all([
    getCollection<{ id: string; user_id: string }>(COLLECTIONS.employees),
    getCollection(COLLECTIONS.users),
  ]);

  const emp = await employeesCol.findOne(
    { id: employeeId, organization_id: p.organizationId },
    { projection: { _id: 0, id: 1, user_id: 1 } },
  );
  if (!emp) throw new NotFoundError("Employee not found");
  if (!active && emp.user_id === p.userId) {
    throw new BadRequestError("Cannot deactivate your own account");
  }

  const now = new Date();
  await employeesCol.updateOne(
    { id: emp.id },
    { $set: { is_active: active, updated_at: now } },
  );
  await usersCol.updateOne(
    { id: emp.user_id },
    {
      $set: active
        ? {
            is_active: true,
            deactivated_at: null,
            failed_login_attempts: 0,
            locked_until: null,
            updated_at: now,
          }
        : {
            is_active: false,
            deactivated_at: now,
            updated_at: now,
          },
    },
  );

  invalidateUserAccessCache(emp.user_id);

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

export async function deleteEmployee(
  p: Principal,
  employeeId: string,
  meta: { requestId?: string; ipAddress?: string; userAgent?: string },
) {
  const [employeesCol, usersCol, rolesCol, userRolesCol, rolePermsCol, studentsCol] =
    await Promise.all([
      getCollection<{ id: string; user_id: string; email?: string; full_name?: string }>(
        COLLECTIONS.employees,
      ),
      getCollection<{ id: string; is_super_admin?: boolean; email?: string }>(COLLECTIONS.users),
      getCollection<{ id: string; organization_id: string; name: string }>(COLLECTIONS.roles),
      getCollection<{ user_id: string; role_id: string }>(COLLECTIONS.userRoles),
      getCollection<{ role_id: string }>(COLLECTIONS.rolePermissions),
      getCollection(COLLECTIONS.students),
    ]);

  const emp = await employeesCol.findOne(
    { id: employeeId, organization_id: p.organizationId },
    { projection: { _id: 0, id: 1, user_id: 1, email: 1, full_name: 1 } },
  );
  if (!emp) throw new NotFoundError("Employee not found");
  if (emp.user_id === p.userId) {
    throw new BadRequestError("Cannot delete your own account");
  }

  const user = await usersCol.findOne(
    { id: emp.user_id, organization_id: p.organizationId },
    { projection: { _id: 0, id: 1, is_super_admin: 1, email: 1 } },
  );
  if (user?.is_super_admin) {
    throw new BadRequestError("Cannot delete a super administrator account");
  }

  // Revoke all active sessions so deleted employee loses access immediately
  invalidateUserAccessCache(emp.user_id);
  await revokeAllUserSessions(emp.user_id, "account_deleted");

  // Preserve students & historical payment attribution; only unassign counselor pointer
  await studentsCol.updateMany(
    { organization_id: p.organizationId, assigned_counselor_id: emp.id },
    { $set: { assigned_counselor_id: null, updated_at: new Date() } },
  );

  // Clean up per-employee custom role & user role mappings
  const customRole = await rolesCol.findOne(
    { organization_id: p.organizationId, name: `emp_perms:${emp.id}` },
    { projection: { _id: 0, id: 1 } },
  );
  if (customRole) {
    await rolePermsCol.deleteMany({ role_id: customRole.id });
    await rolesCol.deleteOne({ id: customRole.id });
  }
  await userRolesCol.deleteMany({ user_id: emp.user_id });

  await employeesCol.deleteOne({ id: emp.id, organization_id: p.organizationId });
  await usersCol.deleteOne({ id: emp.user_id, organization_id: p.organizationId });

  await recordAuditEvent({
    organizationId: p.organizationId,
    actorId: p.userId,
    actorEmail: p.email,
    actorRole: [...p.roles].join(","),
    action: "employee.deleted",
    resourceType: "employee",
    resourceId: employeeId,
    requestId: meta.requestId,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
    changedFields: { deleted_email: user?.email ?? emp.email ?? null },
  });

  return { employee_id: employeeId, deleted: true };
}
