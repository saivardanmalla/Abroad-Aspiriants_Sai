import { Router, type Router as ExpressRouter } from "express";
import {
  authenticate,
  authorizeApplicationAccess,
  authorizePermission,
  authorizeRole,
  authorizeStudentAccess,
} from "../middleware/auth.middleware.js";
import { validateBody } from "../middleware/validate.middleware.js";
import {
  createApplication,
  deleteApplication,
  listScopedApplications,
  updateApplicationStatus,
} from "../services/crm.service.js";
import {
  createApplicationSchema,
  updateApplicationStatusSchema,
} from "../validators/crm.validators.js";

export const applicationsRouter: ExpressRouter = Router();
applicationsRouter.use(authenticate());

function reqMeta(req: { requestId?: string; ip?: string; headers: Record<string, unknown> }) {
  return {
    requestId: req.requestId,
    ipAddress: req.ip,
    userAgent:
      typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"] : undefined,
  };
}

applicationsRouter.get("/", authorizePermission("applications.read"), async (req, res, next) => {
  try {
    const rows = await listScopedApplications(req.principal!);
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

applicationsRouter.post(
  "/",
  authorizePermission("applications.create"),
  validateBody(createApplicationSchema),
  authorizeStudentAccess("student_id", "body"),
  async (req, res, next) => {
    try {
      const row = await createApplication(req.principal!, req.body, reqMeta(req));
      res.status(201).json(row);
    } catch (err) {
      next(err);
    }
  },
);

applicationsRouter.patch(
  "/:id/status",
  authorizePermission("applications.update"),
  authorizeApplicationAccess("id"),
  validateBody(updateApplicationStatusSchema),
  async (req, res, next) => {
    try {
      const updated = await updateApplicationStatus(
        req.principal!,
        String(req.params.id),
        req.body,
        reqMeta(req),
      );
      res.json(updated);
    } catch (err) {
      next(err);
    }
  },
);

applicationsRouter.delete(
  "/:id",
  authorizeRole("admin", "super_admin"),
  authorizeApplicationAccess("id"),
  async (req, res, next) => {
    try {
      const out = await deleteApplication(
        req.principal!,
        String(req.params.id),
        reqMeta(req),
      );
      res.json(out);
    } catch (err) {
      next(err);
    }
  },
);
