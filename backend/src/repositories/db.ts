import crypto from "node:crypto";
import { MongoClient, type Collection, type Db, type Document } from "mongodb";
import { COLLECTIONS, ensureIndexes, type CollectionName } from "@abroad-aspirants/database";
import { env } from "../config/env.js";

export { COLLECTIONS };
export type { CollectionName };

let client: MongoClient | null = null;
let dbInstance: Db | null = null;
let memoryServer: { stop: () => Promise<boolean>; getUri: () => string } | null = null;
let initPromise: Promise<Db> | null = null;

function resolveDbName(uri: string): string {
  if (env.MONGODB_DB_NAME) return env.MONGODB_DB_NAME;
  try {
    const parsed = new URL(uri);
    const pathName = parsed.pathname.replace(/^\//, "").split("/")[0];
    if (pathName) return pathName;
  } catch {
    // Fallback below
  }
  return "abroad_aspirants";
}

async function seedDemoDataIfEmpty(db: Db): Promise<void> {
  const count = await db.collection(COLLECTIONS.users).countDocuments({});
  if (count > 0) return;

  const { ALL_PERMISSIONS, DEFAULT_EMPLOYEE_PERMISSIONS } =
    await import("@abroad-aspirants/shared");
  const { hashPassword } = await import("../utils/crypto.js");

  const orgId = "00000000-0000-4000-8000-000000000001";
  const adminRoleId = "00000000-0000-4000-8000-000000000501";
  const empRoleId = "00000000-0000-4000-8000-000000000502";
  const adminUserId = "00000000-0000-4000-8000-000000000010";
  const empUserId = "00000000-0000-4000-8000-000000000020";
  const empId = "00000000-0000-4000-8000-000000000021";
  const now = new Date();

  const permDocs = ALL_PERMISSIONS.map((code) => ({
    id: crypto.randomUUID(),
    code,
    module: code.split(".")[0] ?? "core",
    description: code,
  }));
  if (permDocs.length > 0) {
    await db.collection(COLLECTIONS.permissions).insertMany(permDocs);
  }

  await db.collection(COLLECTIONS.organizations).insertOne({
    id: orgId,
    name: "Abroad Aspirants",
    slug: "abroad-aspirants",
    is_active: true,
    plan_tier: "enterprise",
    created_at: now,
    updated_at: now,
  });

  await db.collection(COLLECTIONS.organizationSettings).insertOne({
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
  });

  await db.collection(COLLECTIONS.roles).insertMany([
    {
      id: adminRoleId,
      organization_id: orgId,
      name: "admin",
      description: "Organization administrator",
      is_system: true,
      created_at: now,
      updated_at: now,
    },
    {
      id: empRoleId,
      organization_id: orgId,
      name: "employee",
      description: "Counselor / employee",
      is_system: true,
      created_at: now,
      updated_at: now,
    },
  ]);

  const rolePermDocs: Document[] = [];
  for (const perm of permDocs) {
    rolePermDocs.push({
      id: crypto.randomUUID(),
      role_id: adminRoleId,
      permission_id: perm.id,
    });
    if ((DEFAULT_EMPLOYEE_PERMISSIONS as readonly string[]).includes(perm.code)) {
      rolePermDocs.push({
        id: crypto.randomUUID(),
        role_id: empRoleId,
        permission_id: perm.id,
      });
    }
  }
  if (rolePermDocs.length > 0) {
    await db.collection(COLLECTIONS.rolePermissions).insertMany(rolePermDocs);
  }

  const demoPassHash = await hashPassword("demo");
  await db.collection(COLLECTIONS.users).insertMany([
    {
      id: adminUserId,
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
    {
      id: empUserId,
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
  ]);

  await db.collection(COLLECTIONS.userRoles).insertMany([
    { id: crypto.randomUUID(), user_id: adminUserId, role_id: adminRoleId },
    { id: crypto.randomUUID(), user_id: empUserId, role_id: empRoleId },
  ]);

  await db.collection(COLLECTIONS.employees).insertOne({
    id: empId,
    organization_id: orgId,
    user_id: empUserId,
    branch_id: null,
    employee_code: "EMP-DEMO-01",
    department: "Counseling",
    designation: "Senior Counselor",
    phone: null,
    max_active_students: 50,
    is_active: true,
    created_at: now,
    updated_at: now,
  });
}

async function createConnection(): Promise<Db> {
  let uri = env.MONGODB_URI;

  if (!uri) {
    if (!env.allowMemoryMongoFallback) {
      throw new Error(
        "MONGODB_URI is not configured and in-memory MongoDB fallback is disabled outside development/test.",
      );
    }
    const { MongoMemoryServer } = await import("mongodb-memory-server");
    const mongod = await MongoMemoryServer.create();
    memoryServer = mongod;
    uri = mongod.getUri();
  }

  client = new MongoClient(uri, {
    maxPoolSize: Number(process.env.DB_POOL_MAX ?? 20),
    serverSelectionTimeoutMS: 5_000,
    connectTimeoutMS: 5_000,
  });
  await client.connect();
  dbInstance = client.db(resolveDbName(uri));

  await ensureIndexes(dbInstance);

  if (env.NODE_ENV === "development" && !env.MONGODB_URI) {
    await seedDemoDataIfEmpty(dbInstance);
  }

  return dbInstance;
}

export async function getDb(): Promise<Db> {
  if (!initPromise) {
    initPromise = createConnection().catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  return initPromise;
}

export async function getCollection<T extends Document = Document>(
  name: CollectionName,
): Promise<Collection<T>> {
  const db = await getDb();
  return db.collection<T>(name);
}

export async function closeDb(): Promise<void> {
  if (initPromise) {
    await initPromise.catch(() => undefined);
  }
  if (client) {
    await client.close();
    client = null;
  }
  if (memoryServer) {
    await memoryServer.stop();
    memoryServer = null;
  }
  dbInstance = null;
  initPromise = null;
}

export async function pingDatabase(): Promise<boolean> {
  try {
    const db = await getDb();
    await db.command({ ping: 1 });
    return true;
  } catch {
    return false;
  }
}

/**
 * Strip MongoDB internal `_id` field so API payloads keep exact UUID `id` shape.
 */
export function stripId<T extends Record<string, unknown>>(doc: T | null): Omit<T, "_id"> | null {
  if (!doc) return null;
  const { _id: _omit, ...rest } = doc as T & { _id?: unknown };
  return rest as Omit<T, "_id">;
}

export function stripIds<T extends Record<string, unknown>>(docs: T[]): Array<Omit<T, "_id">> {
  return docs.map((d) => {
    const { _id: _omit, ...rest } = d as T & { _id?: unknown };
    return rest as Omit<T, "_id">;
  });
}

/**
 * Atomic per-key sequence counter backed by the `counters` collection.
 * Safe across concurrent writers on standalone MongoDB and replica sets.
 */
export async function nextSequence(key: string): Promise<number> {
  const col = await getCollection<{ key: string; seq: number }>(COLLECTIONS.counters);
  const res = await col.findOneAndUpdate(
    { key },
    { $inc: { seq: 1 } },
    { upsert: true, returnDocument: "after", projection: { _id: 0 } },
  );
  return Number(res?.seq ?? 1);
}
