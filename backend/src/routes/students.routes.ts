import { Router, type Router as ExpressRouter } from "express";
import { z } from "zod";
import {
  archiveStudentController,
  assignStudentController,
  bulkDeleteStudentsController,
  createStudentController,
  deferStudentController,
  getStudentController,
  listStudentsController,
  updateStudentController,
} from "../controllers/student.controller.js";
import {
  authenticate,
  authorizePermission,
  authorizeRole,
  authorizeStudentAccess,
} from "../middleware/auth.middleware.js";
import { validateBody } from "../middleware/validate.middleware.js";
import {
  assignStudentSchema,
  createStudentSchema,
  deferStudentSchema,
  updateStudentSchema,
} from "../validators/crm.validators.js";

export const studentsRouter: ExpressRouter = Router();
studentsRouter.use(authenticate());

studentsRouter.get("/", authorizePermission("students.read"), listStudentsController);

studentsRouter.post(
  "/",
  authorizePermission("students.create"),
  validateBody(createStudentSchema),
  createStudentController,
);

studentsRouter.post(
  "/bulk-delete",
  authorizeRole("admin", "super_admin"),
  authorizePermission("students.delete"),
  validateBody(z.object({ ids: z.array(z.string().min(1)).min(1).max(200) })),
  bulkDeleteStudentsController,
);

studentsRouter.get(
  "/:id",
  authorizePermission("students.read"),
  authorizeStudentAccess("id"),
  getStudentController,
);

studentsRouter.patch(
  "/:id",
  authorizePermission("students.update"),
  authorizeStudentAccess("id"),
  validateBody(updateStudentSchema),
  updateStudentController,
);

studentsRouter.delete(
  "/:id",
  authorizePermission("students.delete"),
  authorizeStudentAccess("id"),
  archiveStudentController,
);

studentsRouter.post(
  "/:id/assign",
  authorizePermission("students.assign"),
  authorizeStudentAccess("id"),
  validateBody(assignStudentSchema),
  assignStudentController,
);

studentsRouter.post(
  "/:id/defer",
  authorizePermission("students.update"),
  authorizeStudentAccess("id"),
  validateBody(deferStudentSchema),
  deferStudentController,
);
