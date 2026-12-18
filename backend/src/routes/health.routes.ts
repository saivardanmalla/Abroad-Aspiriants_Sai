import { Router, type Router as ExpressRouter } from "express";
import { pingDatabase, queryOne } from "../repositories/db.js";

export const healthRouter: ExpressRouter = Router();

healthRouter.get("/health", (_req, res) => {
  res.json({ status: "ok", timestamp: new Date().toISOString() });
});

healthRouter.get("/ready", async (_req, res) => {
  const dbOk = await pingDatabase();
  if (!dbOk) {
    res.status(503).json({ status: "degraded", database: "unavailable" });
    return;
  }
  try {
    const schema = await queryOne<{ ready: boolean }>(
      "SELECT to_regclass('public.users') IS NOT NULL AND to_regclass('public.sessions') IS NOT NULL AS ready",
    );
    if (!schema?.ready) {
      res.status(503).json({ status: "degraded", database: "schema_missing" });
      return;
    }
  } catch {
    res.status(503).json({ status: "degraded", database: "schema_check_failed" });
    return;
  }
  res.json({ status: "ready", database: "ok", timestamp: new Date().toISOString() });
});
