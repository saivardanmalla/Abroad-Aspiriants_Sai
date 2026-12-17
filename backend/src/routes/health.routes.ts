import { Router, type Router as ExpressRouter } from "express";
import { pingDatabase } from "../repositories/db.js";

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
  res.json({ status: "ready", database: "ok", timestamp: new Date().toISOString() });
});
