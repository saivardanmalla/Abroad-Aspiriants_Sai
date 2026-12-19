import crypto from "node:crypto";
import { ALL_PERMISSIONS, DEFAULT_EMPLOYEE_PERMISSIONS } from "@abroad-aspirants/shared";
import { COLLECTIONS, closeDb, getCollection } from "../repositories/db.js";
import { hashPassword } from "../utils/crypto.js";

if (process.env.NODE_ENV === "production") {
  console.error("Refusing to seed demo credentials in production.");
  process.exit(1);
}

const ORG_ID = "00000000-0000-4000-8000-000000000001";
const ADMIN_ROLE_ID = "00000000-0000-4000-8000-000000000501";
const EMP_ROLE_ID = "00000000-0000-4000-8000-000000000502";
const ADMIN_USER_ID = "00000000-0000-4000-8000-000000000010";
const EMP_USER_ID = "00000000-0000-4000-8000-000000000020";
const EMP_ID = "00000000-0000-4000-8000-000000000021";

async function seedDev() {
  const [
    permsCol,
    orgsCol,
    settingsCol,
    rolesCol,
    rolePermsCol,
    usersCol,
    userRolesCol,
    employeesCol,
  ] = await Promise.all([
    getCollection<{ id: string; code: string }>(COLLECTIONS.permissions),
    getCollection<{ id: string; slug: string }>(COLLECTIONS.organizations),
    getCollection(COLLECTIONS.organizationSettings),
    getCollection<{ id: string; organization_id: string; name: string }>(COLLECTIONS.roles),
    getCollection(COLLECTIONS.rolePermissions),
    getCollection<{ id: string; organization_id: string; email: string }>(COLLECTIONS.users),
    getCollection(COLLECTIONS.userRoles),
    getCollection(COLLECTIONS.employees),
  ]);

  const now = new Date();

  for (const code of ALL_PERMISSIONS) {
    await permsCol.updateOne(
      { code },
      {
        $setOnInsert: {
          id: crypto.randomUUID(),
          code,
          module: code.split(".")[0] ?? "core",
          description: code,
        },
      } as never,
      { upsert: true },
    );
  }

  await orgsCol.updateOne(
    { slug: "abroad-aspirants" },
    {
      $setOnInsert: {
        id: ORG_ID,
        name: "Abroad Aspirants",
        slug: "abroad-aspirants",
        is_active: true,
        plan_tier: "enterprise",
        created_at: now,
        updated_at: now,
      },
    } as never,
    { upsert: true },
  );

  const org = await orgsCol.findOne({ slug: "abroad-aspirants" });
  const orgId = org?.id ?? ORG_ID;

  await settingsCol.updateOne(
    { organization_id: orgId },
    {
      $setOnInsert: {
        id: crypto.randomUUID(),
        organization_id: orgId,
        default_currency: "INR",
        timezone: "Asia/Kolkata",
        workflow_config: {},
        notification_config: {},
        storage_policy: {},
        retention_days: 2555,
        created_at: now,
        updated_at: now,
      },
    },
    { upsert: true },
  );

  await rolesCol.updateOne(
    { organization_id: orgId, name: "admin" },
    {
      $setOnInsert: {
        id: ADMIN_ROLE_ID,
        organization_id: orgId,
        name: "admin",
        description: "Organization administrator",
        is_system: true,
        created_at: now,
        updated_at: now,
      },
    } as never,
    { upsert: true },
  );
  await rolesCol.updateOne(
    { organization_id: orgId, name: "employee" },
    {
      $setOnInsert: {
        id: EMP_ROLE_ID,
        organization_id: orgId,
        name: "employee",
        description: "Counselor / employee",
        is_system: true,
        created_at: now,
        updated_at: now,
      },
    } as never,
    { upsert: true },
  );

  const [adminRole, empRole, permRows] = await Promise.all([
    rolesCol.findOne({ organization_id: orgId, name: "admin" }),
    rolesCol.findOne({ organization_id: orgId, name: "employee" }),
    permsCol.find({}).toArray(),
  ]);

  for (const perm of permRows) {
    if (adminRole) {
      await rolePermsCol.updateOne(
        { role_id: adminRole.id, permission_id: perm.id },
        {
          $setOnInsert: {
            id: crypto.randomUUID(),
            role_id: adminRole.id,
            permission_id: perm.id,
          },
        },
        { upsert: true },
      );
    }
    if (empRole && (DEFAULT_EMPLOYEE_PERMISSIONS as readonly string[]).includes(perm.code)) {
      await rolePermsCol.updateOne(
        { role_id: empRole.id, permission_id: perm.id },
        {
          $setOnInsert: {
            id: crypto.randomUUID(),
            role_id: empRole.id,
            permission_id: perm.id,
          },
        },
        { upsert: true },
      );
    }
  }

  const demoPassHash = await hashPassword("demo");

  await usersCol.updateOne(
    { organization_id: orgId, email: "admin@demo.com" },
    {
      $setOnInsert: {
        id: ADMIN_USER_ID,
        organization_id: orgId,
        branch_id: null,
        email: "admin@demo.com",
        full_name: "Admin Demo",
        password_hash: demoPassHash,
        is_active: true,
        is_super_admin: true,
        mfa_enabled: false,
        mfa_secret: null,
        failed_login_attempts: 0,
        locked_until: null,
        password_changed_at: null,
        deactivated_at: null,
        last_login_at: null,
        created_at: now,
        updated_at: now,
      },
    } as never,
    { upsert: true },
  );
  const adminUser = await usersCol.findOne({ organization_id: orgId, email: "admin@demo.com" });
  if (adminUser && adminRole) {
    await userRolesCol.updateOne(
      { user_id: adminUser.id, role_id: adminRole.id },
      { $setOnInsert: { id: crypto.randomUUID(), user_id: adminUser.id, role_id: adminRole.id } },
      { upsert: true },
    );
  }

  await usersCol.updateOne(
    { organization_id: orgId, email: "employee@demo.com" },
    {
      $setOnInsert: {
        id: EMP_USER_ID,
        organization_id: orgId,
        branch_id: null,
        email: "employee@demo.com",
        full_name: "Employee Demo",
        password_hash: demoPassHash,
        is_active: true,
        is_super_admin: false,
        mfa_enabled: false,
        mfa_secret: null,
        failed_login_attempts: 0,
        locked_until: null,
        password_changed_at: null,
        deactivated_at: null,
        last_login_at: null,
        created_at: now,
        updated_at: now,
      },
    } as never,
    { upsert: true },
  );
  const empUser = await usersCol.findOne({ organization_id: orgId, email: "employee@demo.com" });
  if (empUser && empRole) {
    await userRolesCol.updateOne(
      { user_id: empUser.id, role_id: empRole.id },
      { $setOnInsert: { id: crypto.randomUUID(), user_id: empUser.id, role_id: empRole.id } },
      { upsert: true },
    );
    await employeesCol.updateOne(
      { user_id: empUser.id },
      {
        $setOnInsert: {
          id: EMP_ID,
          organization_id: orgId,
          user_id: empUser.id,
          branch_id: null,
          employee_code: "EMP-DEMO-01",
          department: "Counseling",
          designation: "Senior Counselor",
          phone: null,
          max_active_students: 50,
          is_active: true,
          created_at: now,
          updated_at: now,
        },
      },
      { upsert: true },
    );
  }

  console.log("Development seed completed on MongoDB: admin@demo.com and employee@demo.com are ready.");
  await closeDb();
}

seedDev().catch(async (err) => {
  console.error("Seed failed:", err);
  await closeDb();
  process.exit(1);
});
