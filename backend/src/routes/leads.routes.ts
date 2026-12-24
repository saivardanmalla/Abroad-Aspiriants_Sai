import { Router, type Router as ExpressRouter } from "express";
import { authenticate, authorizePermission } from "../middleware/auth.middleware.js";
import { validateBody } from "../middleware/validate.middleware.js";
import { convertLead, createLead, deleteLead, listScopedLeads } from "../services/crm.service.js";
import { createLeadSchema } from "../validators/crm.validators.js";

export const leadsRouter: ExpressRouter = Router();
leadsRouter.use(authenticate());

function reqMeta(req: { requestId?: string; ip?: string; headers: Record<string, unknown> }) {
  return {
    requestId: req.requestId,
    ipAddress: req.ip,
    userAgent:
      typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"] : undefined,
  };
}

leadsRouter.get("/", authorizePermission("leads.read"), async (req, res, next) => {
  try {
    const rows = await listScopedLeads(req.principal!);
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

leadsRouter.post(
  "/",
  authorizePermission("leads.create"),
  validateBody(createLeadSchema),
  async (req, res, next) => {
    try {
      const row = await createLead(req.principal!, req.body, reqMeta(req));
      res.status(201).json(row);
    } catch (err) {
      next(err);
    }
  },
);

leadsRouter.post("/:id/convert", authorizePermission("leads.update"), async (req, res, next) => {
  try {
    const out = await convertLead(req.principal!, String(req.params.id));
    res.status(201).json(out);
  } catch (err) {
    next(err);
  }
});

leadsRouter.delete("/:id", authorizePermission("leads.update"), async (req, res, next) => {
  try {
    const out = await deleteLead(req.principal!, String(req.params.id), reqMeta(req));
    res.json(out);
  } catch (err) {
    next(err);
  }
});
