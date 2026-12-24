import { Router, type Router as ExpressRouter } from "express";
import {
  authenticate,
  authorizePermission,
  authorizeRole,
  authorizeStudentAccess,
} from "../middleware/auth.middleware.js";
import { validateBody } from "../middleware/validate.middleware.js";
import {
  createUniversity,
  deleteUniversity,
  evaluateStudentEligibility,
  listUniversities,
} from "../services/crm.service.js";
import { createUniversitySchema } from "../validators/crm.validators.js";

export const universitiesRouter: ExpressRouter = Router();
universitiesRouter.use(authenticate());

universitiesRouter.get("/", authorizePermission("universities.read"), async (req, res, next) => {
  try {
    const rows = await listUniversities(req.principal!);
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

universitiesRouter.post(
  "/",
  authorizePermission("universities.manage"),
  validateBody(createUniversitySchema),
  async (req, res, next) => {
    try {
      const row = await createUniversity(req.principal!, req.body);
      res.status(201).json(row);
    } catch (err) {
      next(err);
    }
  },
);

universitiesRouter.post(
  "/eligibility/evaluate/:studentId",
  authorizePermission("eligibility.evaluate"),
  authorizeStudentAccess("studentId"),
  async (req, res, next) => {
    try {
      const result = await evaluateStudentEligibility(req.principal!, String(req.params.studentId));
      res.json(result);
    } catch (err) {
      next(err);
    }
  },
);

universitiesRouter.delete(
  "/:id",
  authorizeRole("admin", "super_admin"),
  authorizePermission("universities.manage"),
  async (req, res, next) => {
    try {
      const out = await deleteUniversity(req.principal!, String(req.params.id), {
        requestId: req.requestId,
        ipAddress: req.ip,
        userAgent:
          typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"] : undefined,
      });
      res.json(out);
    } catch (err) {
      next(err);
    }
  },
);
