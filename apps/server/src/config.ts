import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const config = {
  appEnv: process.env.APP_ENV || process.env.NODE_ENV || "development",
  port: Number(process.env.PORT || 8000),
  databaseUrl: process.env.DATABASE_URL?.trim() || undefined,
  pgliteDataDir:
    process.env.PGLITE_DATA_DIR ||
    path.resolve(__dirname, "../../.pgdata"),
  jwtSecret:
    process.env.JWT_SECRET_KEY ||
    "dev-only-pern-jwt-secret-change-in-production-32c",
  csrfSecret:
    process.env.CSRF_SECRET_KEY ||
    "dev-only-pern-csrf-secret-change-in-production-32c",
  accessTokenMinutes: 15,
  refreshTokenDays: 14,
  cookieSecure: process.env.COOKIE_SECURE === "true",
  cookieSameSite: (process.env.COOKIE_SAMESITE || "lax") as "lax" | "strict" | "none",
  corsOrigins: (
    process.env.CORS_ORIGINS ||
    "http://localhost:8080,http://127.0.0.1:8080,http://localhost:3000"
  )
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
  storageDir: path.resolve(process.env.LOCAL_STORAGE_DIR || path.resolve(__dirname, "../../storage_vault")),
  razorpayWebhookSecret: process.env.RAZORPAY_WEBHOOK_SECRET || undefined,
};
