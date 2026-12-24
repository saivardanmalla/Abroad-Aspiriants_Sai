import { Router, type Router as ExpressRouter } from "express";
import { z } from "zod";
import { authenticate, authorizePermission, authorizeRole } from "../middleware/auth.middleware.js";
import { validateBody } from "../middleware/validate.middleware.js";
import { COLLECTIONS, getCollection, stripIds } from "../repositories/db.js";
import {
  createEmployeeWithAccess,
  deleteEmployee,
  listEmployees,
  setEmployeeActiveStatus,
  updateEmployeePermissions,
} from "../services/rbac.service.js";
import {
  createEmployeeSchema,
  updateEmployeePermissionsSchema,
} from "../validators/auth.validators.js";

export const employeesRouter: ExpressRouter = Router();
employeesRouter.use(authenticate());

function reqMeta(req: { requestId?: string; ip?: string; headers: Record<string, unknown> }) {
  return {
    requestId: req.requestId,
    ipAddress: req.ip,
    userAgent:
      typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"] : undefined,
  };
}

employeesRouter.get("/", authorizePermission("employees.read"), async (req, res, next) => {
  try {
    const rows = await listEmployees(req.principal!);
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

employeesRouter.post(
  "/",
  authorizeRole("admin", "super_admin"),
  authorizePermission("employees.create"),
  validateBody(createEmployeeSchema),
  async (req, res, next) => {
    try {
      const emp = await createEmployeeWithAccess(req.principal!, req.body, reqMeta(req));
      res.status(201).json(emp);
    } catch (err) {
      next(err);
    }
  },
);

employeesRouter.put(
  "/:id/permissions",
  authorizeRole("admin", "super_admin"),
  authorizePermission("employees.update"),
  validateBody(updateEmployeePermissionsSchema),
  async (req, res, next) => {
    try {
      const result = await updateEmployeePermissions(
        req.principal!,
        String(req.params.id),
        req.body.permissions,
        reqMeta(req),
      );
      res.json(result);
    } catch (err) {
      next(err);
    }
  },
);

employeesRouter.patch(
  "/:id/status",
  authorizeRole("admin", "super_admin"),
  authorizePermission("employees.update"),
  validateBody(z.object({ is_active: z.boolean() })),
  async (req, res, next) => {
    try {
      const result = await setEmployeeActiveStatus(
        req.principal!,
        String(req.params.id),
        req.body.is_active,
        reqMeta(req),
      );
      res.json(result);
    } catch (err) {
      next(err);
    }
  },
);

employeesRouter.delete(
  "/:id",
  authorizeRole("admin", "super_admin"),
  authorizePermission("employees.update"),
  async (req, res, next) => {
    try {
      const result = await deleteEmployee(
        req.principal!,
        String(req.params.id),
        reqMeta(req),
      );
      res.json(result);
    } catch (err) {
      next(err);
    }
  },
);

employeesRouter.get("/tasks", authorizePermission("dashboard.view"), async (req, res, next) => {
  try {
    const p = req.principal!;
    const tasksCol = await getCollection(COLLECTIONS.tasks);
    const filter: Record<string, unknown> = { organization_id: p.organizationId };
    if (p.isCounselorOnly) {
      filter.assignee_id = p.employeeId;
    }
    const rows = await tasksCol
      .find(filter, { projection: { _id: 0 } })
      .sort({ created_at: -1 })
      .toArray();
    res.json(stripIds(rows));
  } catch (err) {
    next(err);
  }
});
