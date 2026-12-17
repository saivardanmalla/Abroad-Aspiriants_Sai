import { Router, type Router as ExpressRouter } from "express";
import {
  authenticate,
  authorizePermission,
  authorizeStudentAccess,
} from "../middleware/auth.middleware.js";
import { validateBody } from "../middleware/validate.middleware.js";
import { createVisaApplication, listScopedVisaApplications } from "../services/crm.service.js";
import { createVisaSchema } from "../validators/crm.validators.js";

export const visaRouter: ExpressRouter = Router();
visaRouter.use(authenticate());

visaRouter.get("/", authorizePermission("applications.read"), async (req, res, next) => {
  try {
    const rows = await listScopedVisaApplications(req.principal!);
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

visaRouter.post(
  "/",
  authorizePermission("applications.create"),
  validateBody(createVisaSchema),
  authorizeStudentAccess("student_id", "body"),
  async (req, res, next) => {
    try {
      const row = await createVisaApplication(req.principal!, req.body);
      res.status(201).json(row);
    } catch (err) {
      next(err);
    }
  },
);
