import { Router, type Router as ExpressRouter } from "express";
import { z } from "zod";
import { authenticate, authorizePermission, authorizeRole } from "../middleware/auth.middleware.js";
import { validateBody } from "../middleware/validate.middleware.js";
import { query, queryOne } from "../repositories/db.js";
import { auditContextFromReq, recordAuditEvent } from "../services/audit.service.js";
import { getScopedDashboard, listAuditLogs } from "../services/crm.service.js";

export const analyticsRouter: ExpressRouter = Router();
analyticsRouter.use(authenticate());

analyticsRouter.get("/dashboard", authorizePermission("dashboard.view"), async (req, res, next) => {
  try {
    const summary = await getScopedDashboard(req.principal!);
    res.json(summary);
  } catch (err) {
    next(err);
  }
});

analyticsRouter.get(
  "/reports",
  authorizeRole("admin", "super_admin"),
  authorizePermission("reports.view"),
  async (req, res, next) => {
    try {
      const summary = await getScopedDashboard(req.principal!);
      res.json(summary);
    } catch (err) {
      next(err);
    }
  },
);

analyticsRouter.get(
  "/reports/export",
  authorizeRole("admin", "super_admin"),
  authorizePermission("reports.export"),
  async (req, res, next) => {
    try {
      const summary = await getScopedDashboard(req.principal!);
      await recordAuditEvent({
        ...auditContextFromReq(req),
        action: "reports.exported",
        resourceType: "report",
        resourceId: "organization_summary",
      });
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", 'attachment; filename="abroad-aspirants-report.csv"');
      const headers = Object.keys(summary).join(",");
      const values = Object.values(summary).join(",");
      res.send(`${headers}\n${values}\n`);
    } catch (err) {
      next(err);
    }
  },
);

analyticsRouter.get(
  "/audit-logs",
  authorizeRole("admin", "super_admin"),
  authorizePermission("audit.read"),
  async (req, res, next) => {
    try {
      const limit = Number(req.query.limit || 100);
      const rows = await listAuditLogs(req.principal!, limit);
      res.json(rows);
    } catch (err) {
      next(err);
    }
  },
);

analyticsRouter.get(
  "/settings",
  authorizeRole("admin", "super_admin"),
  authorizePermission("settings.manage"),
  async (req, res, next) => {
    try {
      const row = await queryOne(`SELECT * FROM organization_settings WHERE organization_id = $1`, [
        req.principal!.organizationId,
      ]);
      res.json(row ?? {});
    } catch (err) {
      next(err);
    }
  },
);

analyticsRouter.put(
  "/settings",
  authorizeRole("admin", "super_admin"),
  authorizePermission("settings.manage"),
  validateBody(
    z.object({
      default_currency: z.string().min(3).max(10).optional(),
      timezone: z.string().min(2).max(64).optional(),
      retention_days: z.number().int().min(30).max(3650).optional(),
    }),
  ),
  async (req, res, next) => {
    try {
      const orgId = req.principal!.organizationId;
      const updated = await query(
        `UPDATE organization_settings
         SET default_currency = COALESCE($1, default_currency),
             timezone = COALESCE($2, timezone),
             retention_days = COALESCE($3, retention_days),
             updated_at = NOW()
         WHERE organization_id = $4
         RETURNING *`,
        [
          req.body.default_currency ?? null,
          req.body.timezone ?? null,
          req.body.retention_days ?? null,
          orgId,
        ],
      );
      await recordAuditEvent({
        ...auditContextFromReq(req),
        action: "settings.updated",
        resourceType: "organization_settings",
        resourceId: orgId,
        changedFields: req.body,
      });
      res.json(updated[0] ?? {});
    } catch (err) {
      next(err);
    }
  },
);
