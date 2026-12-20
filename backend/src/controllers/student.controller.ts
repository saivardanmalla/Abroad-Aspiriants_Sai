import type { NextFunction, Request, Response } from "express";
import {
  archiveStudent,
  assignStudentCounselor,
  bulkDeleteStudents,
  createStudent,
  deferStudentIntake,
  getStudentById,
  listScopedStudents,
  updateStudent,
} from "../services/student.service.js";
import { NotFoundError } from "../utils/errors.js";

function reqMeta(req: Request) {
  return {
    requestId: req.requestId,
    ipAddress: req.ip,
    userAgent:
      typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"] : undefined,
  };
}

export async function listStudentsController(req: Request, res: Response, next: NextFunction) {
  try {
    const limit = Math.min(200, Math.max(1, Number(req.query.limit || 25)));
    const offset = Math.max(0, Number(req.query.offset || 0));
    const search = typeof req.query.search === "string" ? req.query.search.trim() : undefined;
    const result = await listScopedStudents(req.principal!, { limit, offset, search });
    res.json(result);
  } catch (err) {
    next(err);
  }
}

export async function createStudentController(req: Request, res: Response, next: NextFunction) {
  try {
    const row = await createStudent(req.principal!, req.body, reqMeta(req));
    res.status(201).json(row);
  } catch (err) {
    next(err);
  }
}

export async function bulkDeleteStudentsController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const ids = Array.isArray(req.body?.ids) ? (req.body.ids as string[]) : [];
    const result = await bulkDeleteStudents(req.principal!, ids, reqMeta(req));
    res.json(result);
  } catch (err) {
    next(err);
  }
}

export async function getStudentController(req: Request, res: Response, next: NextFunction) {
  try {
    const student = await getStudentById(req.principal!, String(req.params.id));
    if (!student) throw new NotFoundError("Student not found");
    res.json(student);
  } catch (err) {
    next(err);
  }
}

export async function updateStudentController(req: Request, res: Response, next: NextFunction) {
  try {
    const updated = await updateStudent(
      req.principal!,
      String(req.params.id),
      req.body,
      reqMeta(req),
    );
    res.json(updated);
  } catch (err) {
    next(err);
  }
}

export async function archiveStudentController(req: Request, res: Response, next: NextFunction) {
  try {
    const archived = await archiveStudent(req.principal!, String(req.params.id), reqMeta(req));
    res.json(archived);
  } catch (err) {
    next(err);
  }
}

export async function assignStudentController(req: Request, res: Response, next: NextFunction) {
  try {
    const updated = await assignStudentCounselor(
      req.principal!,
      String(req.params.id),
      req.body.employee_id,
      req.body.notes,
      reqMeta(req),
    );
    res.json(updated);
  } catch (err) {
    next(err);
  }
}

export async function deferStudentController(req: Request, res: Response, next: NextFunction) {
  try {
    const updated = await deferStudentIntake(
      req.principal!,
      String(req.params.id),
      req.body,
      reqMeta(req),
    );
    res.json(updated);
  } catch (err) {
    next(err);
  }
}
