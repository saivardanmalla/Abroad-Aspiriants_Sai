import path from "node:path";
import { z } from "zod";

const isProd = process.env.NODE_ENV === "production";
const isTest = process.env.NODE_ENV === "test";

const EnvSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    PORT: z.coerce.number().int().positive().default(5000),
    MONGODB_URI: z.string().trim().optional(),
    MONGODB_DB_NAME: z.string().trim().optional(),
    ALLOW_MEMORY_MONGO_FALLBACK: z
      .enum(["true", "false"])
      .optional()
      .transform((v) => v === "true"),
    SESSION_SECRET: z.string().min(32).optional(),
    JWT_SECRET_KEY: z.string().min(32).optional(),
    CSRF_SECRET_KEY: z.string().min(32).optional(),
    FRONTEND_URL: z.string().default("http://localhost:8080"),
    CORS_ORIGIN: z.string().default("http://localhost:8080"),
    SESSION_EXPIRY: z.string().default("7d"),
    ACCESS_TOKEN_MINUTES: z.coerce.number().int().positive().default(15),
    REFRESH_TOKEN_DAYS: z.coerce.number().int().positive().default(7),
    COOKIE_SECURE: z
      .enum(["true", "false"])
      .optional()
      .transform((v) => (v !== undefined ? v === "true" : isProd)),
    COOKIE_SAMESITE: z.enum(["lax", "strict", "none"]).default("lax"),
    UPLOAD_TOKEN_EXPIRY: z.coerce.number().int().positive().default(72),
    MAX_UPLOAD_SIZE: z.coerce
      .number()
      .int()
      .positive()
      .default(15 * 1024 * 1024),
    STORAGE_PROVIDER: z.enum(["local", "mongodb", "s3"]).default("local"),
    LOCAL_STORAGE_DIR: z.string().default("./storage_vault"),
    RAZORPAY_WEBHOOK_SECRET: z.string().optional(),
    MAX_FAILED_LOGIN_ATTEMPTS: z.coerce.number().int().positive().default(5),
    ACCOUNT_LOCKOUT_MINUTES: z.coerce.number().int().positive().default(15),
  })
  .superRefine((val, ctx) => {
    if (val.STORAGE_PROVIDER === "s3") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["STORAGE_PROVIDER"],
        message: "STORAGE_PROVIDER=s3 is not supported in this build; use STORAGE_PROVIDER=local with persistent disk.",
      });
    }
    if (val.NODE_ENV === "production") {
      if (!val.MONGODB_URI) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["MONGODB_URI"],
          message: "MONGODB_URI is required in production.",
        });
      }
      if (!val.SESSION_SECRET && !val.JWT_SECRET_KEY) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["SESSION_SECRET"],
          message: "SESSION_SECRET or JWT_SECRET_KEY (min 32 chars) is required in production.",
        });
      }
      if (!val.CSRF_SECRET_KEY) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["CSRF_SECRET_KEY"],
          message: "CSRF_SECRET_KEY (min 32 chars) is required in production.",
        });
      }
    }
  });

const parsed = EnvSchema.parse(process.env);

const devEphemeralJwt = "dev-test-only-ephemeral-session-signing-key-not-for-production-use";
const devEphemeralCsrf = "dev-test-only-ephemeral-csrf-signing-key-not-for-production-use";

export const env = {
  ...parsed,
  isProduction: parsed.NODE_ENV === "production",
  isTest: parsed.NODE_ENV === "test" || isTest,
  allowMemoryMongoFallback:
    parsed.NODE_ENV === "test" ||
    (parsed.NODE_ENV === "development" &&
      (parsed.ALLOW_MEMORY_MONGO_FALLBACK || !parsed.MONGODB_URI)),
  sessionSecret: parsed.SESSION_SECRET ?? parsed.JWT_SECRET_KEY ?? devEphemeralJwt,
  csrfSecret: parsed.CSRF_SECRET_KEY ?? devEphemeralCsrf,
  corsOrigins: parsed.CORS_ORIGIN.split(",")
    .map((s) => s.trim())
    .filter(Boolean),
  storageDir: path.resolve(parsed.LOCAL_STORAGE_DIR),
};
