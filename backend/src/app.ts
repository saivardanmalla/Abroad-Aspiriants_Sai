import cookieParser from "cookie-parser";
import cors from "cors";
import express, { type Express } from "express";
import helmet from "helmet";
import { env } from "./config/env.js";
import { errorHandler, notFoundHandler } from "./middleware/error-handler.js";
import { apiLimiter } from "./middleware/rate-limit.middleware.js";
import { requestContextMiddleware } from "./middleware/request-context.js";
import { analyticsRouter } from "./routes/analytics.routes.js";
import { applicationsRouter } from "./routes/applications.routes.js";
import { authRouter } from "./routes/auth.routes.js";
import { documentPortalRouter, documentsRouter } from "./routes/documents.routes.js";
import { employeesRouter } from "./routes/employees.routes.js";
import { healthRouter } from "./routes/health.routes.js";
import { leadsRouter } from "./routes/leads.routes.js";
import { paymentsRouter, razorpayWebhookRouter } from "./routes/payments.routes.js";
import { studentsRouter } from "./routes/students.routes.js";
import { universitiesRouter } from "./routes/universities.routes.js";
import { visaRouter } from "./routes/visa.routes.js";

const DEV_LOCAL_ORIGIN_RE =
  /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\]|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})(:\d+)?$/i;

export function isAllowedCorsOrigin(
  origin: string | undefined,
  opts: { allowedOrigins: string[]; isDevelopment: boolean } = {
    allowedOrigins: env.corsOrigins,
    isDevelopment: !env.isProduction && !env.isTest,
  },
): boolean {
  if (!origin) return true;
  if (opts.allowedOrigins.includes(origin)) return true;
  if (opts.isDevelopment && DEV_LOCAL_ORIGIN_RE.test(origin)) return true;
  return false;
}

export function createApp(): Express {
  const app = express();

  app.disable("x-powered-by");
  app.set("trust proxy", 1);

  app.use(
    helmet({
      contentSecurityPolicy: env.isProduction ? undefined : false,
      crossOriginResourcePolicy: { policy: "same-site" },
    }),
  );

  app.use(
    cors({
      origin: (origin, callback) => {
        if (isAllowedCorsOrigin(origin)) {
          callback(null, true);
          return;
        }
        callback(new Error("CORS origin not allowed"));
      },
      credentials: true,
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      allowedHeaders: [
        "Content-Type",
        "Authorization",
        "X-CSRF-Token",
        "Idempotency-Key",
        "X-Request-Id",
      ],
    }),
  );

  app.use(cookieParser());
  app.use(requestContextMiddleware);

  // Raw body routes must run before express.json()
  app.use("/api/v1/payments/webhooks", razorpayWebhookRouter);
  app.use("/api/v1/documents/portal", documentPortalRouter);

  app.use(express.json({ limit: "2mb" }));
  app.use(apiLimiter);

  app.use("/", healthRouter);
  app.use("/api", healthRouter);
  app.use("/api/v1", healthRouter);
  app.use("/api/v1/auth", authRouter);
  app.use("/api/v1/employees", employeesRouter);
  app.use("/api/v1/students", studentsRouter);
  app.use("/api/v1/applications", applicationsRouter);
  app.use("/api/v1/documents", documentsRouter);
  app.use("/api/v1/payments", paymentsRouter);
  app.use("/api/v1/leads", leadsRouter);
  app.use("/api/v1/universities", universitiesRouter);
  app.use("/api/v1/visa", visaRouter);
  app.use("/api/v1/analytics", analyticsRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
