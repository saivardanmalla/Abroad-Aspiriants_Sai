import { Kysely, PostgresDialect } from "kysely";
import { Pool } from "pg";
import type { Database } from "./database.types.js";

const isProduction = process.env.NODE_ENV === "production";
const rawUrl = process.env.DATABASE_URL?.trim();

if (isProduction && !rawUrl) {
  throw new Error("DATABASE_URL is required in production; refusing insecure fallback.");
}

const connectionString = rawUrl || "postgresql://postgres:postgres@localhost:5432/abroad_aspirants";

export const pool = new Pool({
  connectionString,
  max: Number(process.env.DB_POOL_MAX ?? 20),
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000,
});

export const db = new Kysely<Database>({
  dialect: new PostgresDialect({ pool }),
});

export async function closeDb(): Promise<void> {
  await db.destroy();
}
