import { Router, type Router as ExpressRouter } from "express";
import {
  authenticate,
  authorizePermission,
  authorizeStudentAccess,
} from "../middleware/auth.middleware.js";
import { validateBody } from "../middleware/validate.middleware.js";
import {
  createUniversity,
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
