import { createApp } from "./app.js";
import { env } from "./config/env.js";
import { closeDb } from "./repositories/db.js";
import { logger } from "./utils/logger.js";

const app = createApp();

const server = app.listen(env.PORT, "0.0.0.0", () => {
  logger.info(
    { port: env.PORT, env: env.NODE_ENV, memoryMongoFallback: env.allowMemoryMongoFallback },
    "Authoritative backend server listening",
  );
});

async function shutdown(signal: string) {
  logger.info({ signal }, "Shutting down backend server gracefully");
  server.close(async () => {
    await closeDb();
    logger.info("Backend server and database pool closed");
    process.exit(0);
  });
  setTimeout(() => {
    logger.error("Forced exit after shutdown timeout");
    process.exit(1);
  }, 10_000).unref();
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
