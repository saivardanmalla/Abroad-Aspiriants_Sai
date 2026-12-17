import crypto from "node:crypto";
import { ALL_PERMISSIONS, DEFAULT_EMPLOYEE_PERMISSIONS } from "@abroad-aspirants/shared";
import { closeDb, query, queryOne } from "../repositories/db.js";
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
  for (const code of ALL_PERMISSIONS) {
    await query(
      `INSERT INTO permissions (id, code, module, description)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (code) DO NOTHING`,
      [crypto.randomUUID(), code, code.split(".")[0] ?? "core", code],
    );
  }

  await query(
    `INSERT INTO organizations (id, name, slug)
     VALUES ($1, 'Abroad Aspirants', 'abroad-aspirants')
     ON CONFLICT (slug) DO NOTHING`,
    [ORG_ID],
  );

  const org = await queryOne<{ id: string }>(
    `SELECT id FROM organizations WHERE slug = 'abroad-aspirants'`,
  );
  const orgId = org?.id ?? ORG_ID;

  await query(
    `INSERT INTO organization_settings (id, organization_id)
     VALUES ($1, $2)
     ON CONFLICT (organization_id) DO NOTHING`,
    [crypto.randomUUID(), orgId],
  );

  await query(
    `INSERT INTO roles (id, organization_id, name, description, is_system)
     VALUES ($1, $2, 'admin', 'Organization administrator', TRUE),
            ($3, $2, 'employee', 'Counselor / employee', TRUE)
     ON CONFLICT (organization_id, name) DO NOTHING`,
    [ADMIN_ROLE_ID, orgId, EMP_ROLE_ID],
  );

  const adminRole = await queryOne<{ id: string }>(
    `SELECT id FROM roles WHERE organization_id = $1 AND name = 'admin'`,
    [orgId],
  );
  const empRole = await queryOne<{ id: string }>(
    `SELECT id FROM roles WHERE organization_id = $1 AND name = 'employee'`,
    [orgId],
  );

  const permRows = await query<{ id: string; code: string }>(`SELECT id, code FROM permissions`);
  for (const perm of permRows) {
    if (adminRole) {
      await query(
        `INSERT INTO role_permissions (id, role_id, permission_id)
         VALUES ($1, $2, $3) ON CONFLICT (role_id, permission_id) DO NOTHING`,
        [crypto.randomUUID(), adminRole.id, perm.id],
      );
    }
    if (empRole && (DEFAULT_EMPLOYEE_PERMISSIONS as readonly string[]).includes(perm.code)) {
      await query(
        `INSERT INTO role_permissions (id, role_id, permission_id)
         VALUES ($1, $2, $3) ON CONFLICT (role_id, permission_id) DO NOTHING`,
        [crypto.randomUUID(), empRole.id, perm.id],
      );
    }
  }

  const demoPassHash = await hashPassword("demo");

  await query(
    `INSERT INTO users (id, organization_id, email, full_name, password_hash, is_active, is_super_admin)
     VALUES ($1, $2, 'admin@demo.com', 'Admin Demo', $3, TRUE, TRUE)
     ON CONFLICT (organization_id, email) DO NOTHING`,
    [ADMIN_USER_ID, orgId, demoPassHash],
  );
  const adminUser = await queryOne<{ id: string }>(
    `SELECT id FROM users WHERE organization_id = $1 AND email = 'admin@demo.com'`,
    [orgId],
  );
  if (adminUser && adminRole) {
    await query(
      `INSERT INTO user_roles (id, user_id, role_id)
       VALUES ($1, $2, $3) ON CONFLICT (user_id, role_id) DO NOTHING`,
      [crypto.randomUUID(), adminUser.id, adminRole.id],
    );
  }

  await query(
    `INSERT INTO users (id, organization_id, email, full_name, password_hash, is_active, is_super_admin)
     VALUES ($1, $2, 'employee@demo.com', 'Employee Demo', $3, TRUE, FALSE)
     ON CONFLICT (organization_id, email) DO NOTHING`,
    [EMP_USER_ID, orgId, demoPassHash],
  );
  const empUser = await queryOne<{ id: string }>(
    `SELECT id FROM users WHERE organization_id = $1 AND email = 'employee@demo.com'`,
    [orgId],
  );
  if (empUser && empRole) {
    await query(
      `INSERT INTO user_roles (id, user_id, role_id)
       VALUES ($1, $2, $3) ON CONFLICT (user_id, role_id) DO NOTHING`,
      [crypto.randomUUID(), empUser.id, empRole.id],
    );
    await query(
      `INSERT INTO employees (id, organization_id, user_id, employee_code, department, designation, is_active)
       VALUES ($1, $2, $3, 'EMP-DEMO-01', 'Counseling', 'Senior Counselor', TRUE)
       ON CONFLICT (user_id) DO NOTHING`,
      [EMP_ID, orgId, empUser.id],
    );
  }

  console.log("Development seed completed: admin@demo.com and employee@demo.com are ready.");
  await closeDb();
}

seedDev().catch(async (err) => {
  console.error("Seed failed:", err);
  await closeDb();
  process.exit(1);
});
