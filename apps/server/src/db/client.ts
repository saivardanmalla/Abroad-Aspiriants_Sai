import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { PGlite } from "@electric-sql/pglite";
import { config } from "../config.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export interface DbRunner {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<T[]>;
  exec(sql: string): Promise<void>;
  close(): Promise<void>;
}

let runnerPromise: Promise<DbRunner> | null = null;

async function createRunner(): Promise<DbRunner> {
  if (config.databaseUrl) {
    const pool = new pg.Pool({ connectionString: config.databaseUrl });
    return {
      async query<T = Record<string, unknown>>(text: string, params: unknown[] = []) {
        const res = await pool.query(text, params);
        return res.rows as T[];
      },
      async exec(sql: string) {
        await pool.query(sql);
      },
      async close() {
        await pool.end();
      },
    };
  }

  const isTest = process.env.APP_ENV === "test" || config.appEnv === "test";
  const dataDir = isTest
    ? fs.mkdtempSync(path.join(os.tmpdir(), "aa-pern-test-"))
    : config.pgliteDataDir;
  fs.mkdirSync(dataDir, { recursive: true });
  const pglite = new PGlite(dataDir);
  await pglite.waitReady;

  return {
    async query<T = Record<string, unknown>>(text: string, params: unknown[] = []) {
      const res = await pglite.query<T>(text, params);
      return res.rows;
    },
    async exec(sql: string) {
      await pglite.exec(sql);
    },
    async close() {
      await pglite.close();
    },
  };
}

export async function getDb(): Promise<DbRunner> {
  if (!runnerPromise) {
    runnerPromise = createRunner();
  }
  return runnerPromise;
}

export async function resetDbForTest(): Promise<void> {
  if (runnerPromise) {
    const r = await runnerPromise;
    await r.close();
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

export async function ensureSchema(): Promise<void> {
  const db = await getDb();
  const schemaPath = path.resolve(__dirname, "./schema.sql");
  const sql = fs.readFileSync(schemaPath, "utf8");
  await db.exec(sql);
}
