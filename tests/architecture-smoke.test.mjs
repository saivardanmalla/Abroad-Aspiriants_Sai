import { describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

describe("Monorepo Architecture Verification", () => {
  test("Primary monorepo directories exist and legacy apps/server is consolidated", () => {
    for (const dir of [
      "frontend/src",
      "frontend/src/features",
      "backend/src/controllers",
      "backend/src/services",
      "backend/src/routes",
      "database/src",
      "packages/shared/src",
      "scripts",
      "docs",
      ".github/workflows",
    ]) {
      assert.equal(fs.existsSync(path.join(root, dir)), true, `Expected directory ${dir}`);
    }
    assert.equal(
      fs.existsSync(path.join(root, "apps/server")),
      false,
      "apps/server should be removed",
    );
    assert.equal(
      fs.existsSync(path.join(root, "src")),
      false,
      "root src should be moved to frontend/src",
    );
  });

  test("Database client, collections, and root launcher exist", () => {
    assert.equal(fs.existsSync(path.join(root, "database/src/client.ts")), true);
    assert.equal(fs.existsSync(path.join(root, "database/src/collections.ts")), true);
    assert.equal(fs.existsSync(path.join(root, "scripts/start-all.mjs")), true);
  });
});
