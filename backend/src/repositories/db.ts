import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import pg from "pg";
import { env } from "../config/env.js";
import type { Principal } from "../types/auth.js";

export interface DbClient {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<T[]>;
  exec(sql: string): Promise<void>;
  close(): Promise<void>;
}

let pool: pg.Pool | null = null;
let pglite: PGlite | null = null;
let runnerPromise: Promise<DbClient> | null = null;

async function createRunner(): Promise<DbClient> {
  if (env.DATABASE_URL) {
    pool = new pg.Pool({
      connectionString: env.DATABASE_URL,
      max: Number(process.env.DB_POOL_MAX ?? 20),
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
    });
    return {
      async query<T = Record<string, unknown>>(text: string, params: unknown[] = []) {
        const res = await pool!.query(text, params);
        return res.rows as T[];
      },
      async exec(sqlText: string) {
        await pool!.query(sqlText);
      },
      async close() {
        await pool?.end();
        pool = null;
      },
    };
  }

  if (!env.allowPgliteFallback) {
    throw new Error(
      "DATABASE_URL is not configured and PGLite fallback is disabled outside development/test.",
    );
  }

  pglite = new PGlite();
  await pglite.waitReady;

  if (env.NODE_ENV === "development") {
    const schemaPath = path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      "../../../database/schema.sql",
    );
    if (fs.existsSync(schemaPath)) {
      await pglite.exec(fs.readFileSync(schemaPath, "utf8"));
    }
    await pglite.exec(`
      ALTER TABLE users ADD COLUMN IF NOT EXISTS failed_login_attempts INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS locked_until TIMESTAMPTZ;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS password_changed_at TIMESTAMPTZ;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS deactivated_at TIMESTAMPTZ;
      CREATE TABLE IF NOT EXISTS sessions (
        id UUID PRIMARY KEY,
        organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        token_hash VARCHAR(128) NOT NULL UNIQUE,
        refresh_token_hash VARCHAR(128) UNIQUE,
        token_family VARCHAR(64) NOT NULL,
        csrf_secret_hash VARCHAR(128) NOT NULL,
        ip_address VARCHAR(64),
        user_agent TEXT,
        last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        expires_at TIMESTAMPTZ NOT NULL,
        revoked_at TIMESTAMPTZ,
        revocation_reason VARCHAR(120),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS login_attempts (
        id UUID PRIMARY KEY,
        organization_id UUID REFERENCES organizations(id) ON DELETE SET NULL,
        user_id UUID REFERENCES users(id) ON DELETE SET NULL,
        email VARCHAR(255) NOT NULL,
        ip_address VARCHAR(64),
        user_agent TEXT,
        success BOOLEAN NOT NULL,
        failure_reason VARCHAR(120),
        attempted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS password_reset_tokens (
        id UUID PRIMARY KEY,
        organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        token_hash VARCHAR(128) NOT NULL UNIQUE,
        expires_at TIMESTAMPTZ NOT NULL,
        used_at TIMESTAMPTZ,
        created_by_ip VARCHAR(64),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS student_assignments (
        id UUID PRIMARY KEY,
        organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        student_id UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
        employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
        assigned_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        unassigned_at TIMESTAMPTZ,
        notes TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    const existing = await pglite.query<{ count: string }>(
      "SELECT COUNT(*)::text AS count FROM users",
    );
    if (Number(existing.rows[0]?.count ?? 0) === 0) {
      const { ALL_PERMISSIONS, DEFAULT_EMPLOYEE_PERMISSIONS } =
        await import("@abroad-aspirants/shared");
      const { hashPassword } = await import("../utils/crypto.js");
      const crypto = await import("node:crypto");
      const orgId = "00000000-0000-4000-8000-000000000001";
      const adminRoleId = "00000000-0000-4000-8000-000000000501";
      const empRoleId = "00000000-0000-4000-8000-000000000502";
      const adminUserId = "00000000-0000-4000-8000-000000000010";
      const empUserId = "00000000-0000-4000-8000-000000000020";
      const empId = "00000000-0000-4000-8000-000000000021";

      for (const code of ALL_PERMISSIONS) {
        await pglite.query(
          `INSERT INTO permissions (id, code, module, description) VALUES ($1, $2, $3, $4) ON CONFLICT (code) DO NOTHING`,
          [crypto.randomUUID(), code, code.split(".")[0] ?? "core", code],
        );
      }
      await pglite.query(
        `INSERT INTO organizations (id, name, slug) VALUES ($1, 'Abroad Aspirants', 'abroad-aspirants') ON CONFLICT (slug) DO NOTHING`,
        [orgId],
      );
      await pglite.query(
        `INSERT INTO organization_settings (id, organization_id) VALUES ($1, $2) ON CONFLICT (organization_id) DO NOTHING`,
        [crypto.randomUUID(), orgId],
      );
      await pglite.query(
        `INSERT INTO roles (id, organization_id, name, description, is_system) VALUES ($1, $2, 'admin', 'Organization administrator', TRUE), ($3, $2, 'employee', 'Counselor / employee', TRUE) ON CONFLICT (organization_id, name) DO NOTHING`,
        [adminRoleId, orgId, empRoleId],
      );
      const permRows = await pglite.query<{ id: string; code: string }>(
        `SELECT id, code FROM permissions`,
      );
      for (const perm of permRows.rows) {
        await pglite.query(
          `INSERT INTO role_permissions (id, role_id, permission_id) VALUES ($1, $2, $3) ON CONFLICT (role_id, permission_id) DO NOTHING`,
          [crypto.randomUUID(), adminRoleId, perm.id],
        );
        if ((DEFAULT_EMPLOYEE_PERMISSIONS as readonly string[]).includes(perm.code)) {
          await pglite.query(
            `INSERT INTO role_permissions (id, role_id, permission_id) VALUES ($1, $2, $3) ON CONFLICT (role_id, permission_id) DO NOTHING`,
            [crypto.randomUUID(), empRoleId, perm.id],
          );
        }
      }
      const demoPassHash = await hashPassword("demo");
      await pglite.query(
        `INSERT INTO users (id, organization_id, email, full_name, password_hash, is_active, is_super_admin) VALUES ($1, $2, 'admin@demo.com', 'Admin Demo', $3, TRUE, TRUE) ON CONFLICT (organization_id, email) DO NOTHING`,
        [adminUserId, orgId, demoPassHash],
      );
      await pglite.query(
        `INSERT INTO user_roles (id, user_id, role_id) VALUES ($1, $2, $3) ON CONFLICT (user_id, role_id) DO NOTHING`,
        [crypto.randomUUID(), adminUserId, adminRoleId],
      );
      await pglite.query(
        `INSERT INTO users (id, organization_id, email, full_name, password_hash, is_active, is_super_admin) VALUES ($1, $2, 'employee@demo.com', 'Employee Demo', $3, TRUE, FALSE) ON CONFLICT (organization_id, email) DO NOTHING`,
        [empUserId, orgId, demoPassHash],
      );
      await pglite.query(
        `INSERT INTO user_roles (id, user_id, role_id) VALUES ($1, $2, $3) ON CONFLICT (user_id, role_id) DO NOTHING`,
        [crypto.randomUUID(), empUserId, empRoleId],
      );
      await pglite.query(
        `INSERT INTO employees (id, organization_id, user_id, employee_code, department, designation, is_active) VALUES ($1, $2, $3, 'EMP-DEMO-01', 'Counseling', 'Senior Counselor', TRUE) ON CONFLICT (user_id) DO NOTHING`,
        [empId, orgId, empUserId],
      );
    }
  }

  return {
    async query<T = Record<string, unknown>>(text: string, params: unknown[] = []) {
      const res = await pglite!.query<T>(text, params);
      return res.rows;
    },
    async exec(sqlText: string) {
      await pglite!.exec(sqlText);
    },
    async close() {
      await pglite?.close();
      pglite = null;
    },
  };
}

export async function getDb(): Promise<DbClient> {
  if (!runnerPromise) {
    runnerPromise = createRunner().catch((err) => {
      runnerPromise = null;
      throw err;
    });
  }
  return runnerPromise;
}

export async function closeDb(): Promise<void> {
  if (runnerPromise) {
    const db = await runnerPromise;
    await db.close();
    runnerPromise = null;
  }
}

export async function query<T = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  const db = await getDb();
  return db.query<T>(text, params);
}

export async function queryOne<T = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
): Promise<T | null> {
  const rows = await query<T>(text, params);
  return rows[0] ?? null;
}

export interface TxClient {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<T[]>;
  queryOne<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<T | null>;
}

/**
 * Execute work atomically in a SQL transaction.
 * When `principal` is supplied, sets PostgreSQL session-local RLS context variables.
 */
export async function withTransaction<T>(
  fn: (tx: TxClient) => Promise<T>,
  principal?: Pick<Principal, "organizationId" | "isAdmin" | "employeeId">,
): Promise<T> {
  await getDb();

  if (pool) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      if (principal) {
        await client.query("SELECT set_config('app.rls_enforced', 'true', true)");
        await client.query("SELECT set_config('app.current_org_id', $1, true)", [
          principal.organizationId,
        ]);
        await client.query("SELECT set_config('app.is_admin', $1, true)", [
          principal.isAdmin ? "true" : "false",
        ]);
        await client.query("SELECT set_config('app.current_employee_id', $1, true)", [
          principal.employeeId ?? "",
        ]);
      }
      const tx: TxClient = {
        async query<R = Record<string, unknown>>(text: string, params: unknown[] = []) {
          const res = await client.query(text, params);
          return res.rows as R[];
        },
        async queryOne<R = Record<string, unknown>>(text: string, params: unknown[] = []) {
          const res = await client.query(text, params);
          return (res.rows[0] as R | undefined) ?? null;
        },
      };
      const result = await fn(tx);
      await client.query("COMMIT");
      return result;
    } catch (err) {
      try {
        await client.query("ROLLBACK");
      } catch {
        // Preserve original error
      }
      throw err;
    } finally {
      client.release();
    }
  }

  // PGLite test/dev fallback
  return pglite!.transaction(async (pgTx) => {
    if (principal) {
      await pgTx.query("SELECT set_config('app.rls_enforced', 'true', true)");
      await pgTx.query("SELECT set_config('app.current_org_id', $1, true)", [
        principal.organizationId,
      ]);
      await pgTx.query("SELECT set_config('app.is_admin', $1, true)", [
        principal.isAdmin ? "true" : "false",
      ]);
      await pgTx.query("SELECT set_config('app.current_employee_id', $1, true)", [
        principal.employeeId ?? "",
      ]);
    }
    const tx: TxClient = {
      async query<R = Record<string, unknown>>(text: string, params: unknown[] = []) {
        const res = await pgTx.query<R>(text, params);
        return res.rows;
      },
      async queryOne<R = Record<string, unknown>>(text: string, params: unknown[] = []) {
        const res = await pgTx.query<R>(text, params);
        return res.rows[0] ?? null;
      },
    };
    return fn(tx);
  });
}

export async function pingDatabase(): Promise<boolean> {
  try {
    await query("SELECT 1 AS ok");
    return true;
  } catch {
    return false;
  }
}
