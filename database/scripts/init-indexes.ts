import { closeDb, ensureIndexes, getMongoDb } from "../src/index.js";

async function main() {
  const db = await getMongoDb();
  await ensureIndexes(db);
  console.log(`MongoDB indexes initialized on database "${db.databaseName}".`);
  await closeDb();
}

main().catch(async (err) => {
  console.error("Failed to initialize MongoDB indexes:", err);
  await closeDb().catch(() => undefined);
  process.exit(1);
});
