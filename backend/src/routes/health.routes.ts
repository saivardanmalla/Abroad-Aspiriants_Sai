import { Router, type Router as ExpressRouter } from "express";
import { COLLECTIONS, getDb, pingDatabase } from "../repositories/db.js";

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
    const db = await getDb();
    await db.collection(COLLECTIONS.users).findOne({}, { projection: { _id: 1 } });
  } catch {
    res.status(503).json({ status: "degraded", database: "check_failed" });
    return;
  }
  res.json({ status: "ready", database: "mongodb", timestamp: new Date().toISOString() });
});
