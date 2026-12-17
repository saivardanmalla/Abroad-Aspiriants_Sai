export { studentsRouter } from "../../routes/students.routes.js";
export * from "../../controllers/student.controller.js";
export * from "../../services/student.service.js";
export {
  createStudentSchema,
  updateStudentSchema,
  assignStudentSchema,
  deferStudentSchema,
} from "../../validators/crm.validators.js";
