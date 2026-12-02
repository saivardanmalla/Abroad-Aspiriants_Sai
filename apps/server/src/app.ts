import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import rateLimit from "express-rate-limit";
import helmet from "helmet";
import { config } from "./config.ts";
import { query } from "./db/client.ts";
import { analyticsRouter } from "./routes/analytics.ts";
import { applicationsRouter } from "./routes/applications.ts";
import { authRouter } from "./routes/auth.ts";
import { documentsRouter } from "./routes/documents.ts";
import { employeesRouter } from "./routes/employees.ts";
import { leadsRouter } from "./routes/leads.ts";
import { paymentsRouter } from "./routes/payments.ts";
import { studentsRouter } from "./routes/students.ts";
import { universitiesRouter } from "./routes/universities.ts";
import { visaRouter } from "./routes/visa.ts";

export function createApp() {
  const app = express();
  app.use(helmet());
  app.use(
    cors({
      origin: config.corsOrigins,
      credentials: true,
    }),
  );
  app.use(cookieParser());

  // Keep raw body available for Razorpay webhook signature verification
  app.use("/api/v1/payments/webhooks", paymentsRouter);

  app.use(express.json({ limit: "2mb" }));

  if (config.appEnv !== "test") {
    app.use(
      "/api/v1/auth",
      rateLimit({ windowMs: 60_000, max: 30, standardHeaders: true, legacyHeaders: false }),
    );
    app.use(
      "/api/v1",
      rateLimit({ windowMs: 60_000, max: 180, standardHeaders: true, legacyHeaders: false }),
    );
  }

  app.get("/health", (_req, res) => {
    res.json({ status: "ok", stack: "PERN" });
  });

  app.get("/ready", async (_req, res) => {
    await query("SELECT 1");
    res.json({ status: "ready" });
  });

  app.use("/api/v1/auth", authRouter);
  app.use("/api/v1/students", studentsRouter);
  app.use("/api/v1/leads", leadsRouter);
  app.use("/api/v1/universities", universitiesRouter);
  app.use("/api/v1/applications", applicationsRouter);
  app.use("/api/v1/documents", documentsRouter);
  app.use("/api/v1/payments", paymentsRouter);
  app.use("/api/v1/visa", visaRouter);
  app.use("/api/v1/employees", employeesRouter);
  app.use("/api/v1/analytics", analyticsRouter);

  return app;
}
