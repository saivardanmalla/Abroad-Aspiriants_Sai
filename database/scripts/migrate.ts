import * as path from "node:path";
import { promises as fs } from "node:fs";
import { pathToFileURL } from "node:url";
import { Migrator, type Migration, type MigrationProvider } from "kysely";
import { closeDb, db } from "../src/index.js";

/**
 * Windows-safe MigrationProvider: converts absolute file paths to `file://` URLs
 * before dynamic `import()`, avoiding Node ESM `ERR_UNSUPPORTED_ESM_URL_SCHEME`.
 */
class UrlMigrationProvider implements MigrationProvider {
  constructor(private readonly migrationFolder: string) {}

  async getMigrations(): Promise<Record<string, Migration>> {
    const entries = await fs.readdir(this.migrationFolder);
    const migrations: Record<string, Migration> = {};
    for (const fileName of entries.sort()) {
      if (!fileName.endsWith(".ts") && !fileName.endsWith(".js") && !fileName.endsWith(".mjs")) {
        continue;
      }
      if (fileName.endsWith(".d.ts")) continue;
      const fullPath = path.join(this.migrationFolder, fileName);
      const name = fileName.replace(/\.(ts|js|mjs)$/, "");
      const mod = (await import(pathToFileURL(fullPath).href)) as Migration;
      migrations[name] = mod;
    }
    return migrations;
  }
}

async function runMigrations(): Promise<void> {
  const migrator = new Migrator({
    db,
    provider: new UrlMigrationProvider(path.resolve(import.meta.dirname, "../migrations")),
  });

  const { error, results } = await migrator.migrateToLatest();

  results?.forEach((result) => {
    if (result.status === "Success") {
      console.log(`Migration "${result.migrationName}" executed successfully`);
    } else if (result.status === "Error") {
      console.error(`Failed to execute migration "${result.migrationName}"`);
    }
  });

  if (error) {
    console.error("Migration failed:", error);
    process.exitCode = 1;
  }

  await closeDb();
}

void runMigrations();
