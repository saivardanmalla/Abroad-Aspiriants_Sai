import crypto from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { recordAuditEvent } from "../audit.ts";
import { query, queryOne } from "../db/client.ts";
import { requireAuth, type Principal } from "../middleware/auth.ts";

export const studentsRouter = Router();
studentsRouter.use(requireAuth);

const createStudentSchema = z.object({
  first_name: z.string().min(1).max(100),
  last_name: z.string().min(1).max(100),
  email: z.string().email(),
  phone: z.string().min(5).max(40),
  intake: z.string().min(2).max(64),
  branch_id: z.string().uuid().optional(),
  assigned_counselor_id: z.string().uuid().optional(),
  notes: z.string().optional(),
});

async function getScopedStudent(id: string, p: Principal) {
  if (p.isCounselorOnly) {
    if (!p.employeeId) return null;
    return queryOne(
      `SELECT * FROM students WHERE id = $1 AND organization_id = $2 AND assigned_counselor_id = $3 AND is_archived = FALSE`,
      [id, p.organizationId, p.employeeId],
    );
  }
  return queryOne(
    `SELECT * FROM students WHERE id = $1 AND organization_id = $2 AND is_archived = FALSE`,
    [id, p.organizationId],
  );
}

studentsRouter.get("/", async (req, res) => {
  const p = req.principal!;
  const limit = Math.min(200, Math.max(1, Number(req.query.limit || 25)));
  const offset = Math.max(0, Number(req.query.offset || 0));
  const search = typeof req.query.search === "string" ? req.query.search.trim() : "";

  const params: unknown[] = [p.organizationId];
  let where = `organization_id = $1 AND is_archived = FALSE`;

  if (p.isCounselorOnly) {
    params.push(p.employeeId ?? "00000000-0000-0000-0000-000000000000");
    where += ` AND assigned_counselor_id = $${params.length}`;
  }
  if (search) {
    params.push(`%${search}%`);
    const idx = params.length;
    where += ` AND (first_name ILIKE $${idx} OR last_name ILIKE $${idx} OR email ILIKE $${idx} OR student_code ILIKE $${idx})`;
  }

  const countRow = await queryOne<{ cnt: string }>(
    `SELECT COUNT(*)::text AS cnt FROM students WHERE ${where}`,
    params,
  );
  params.push(limit, offset);
  const items = await query(
    `SELECT * FROM students WHERE ${where} ORDER BY created_at DESC LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params,
  );
  res.json({ items, total: Number(countRow?.cnt || 0), limit, offset });
});

studentsRouter.post("/", async (req, res) => {
  const p = req.principal!;
  const parsed = createStudentSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.flatten() });
    return;
  }
  const d = parsed.data;
  const countRow = await queryOne<{ cnt: string }>(
    `SELECT COUNT(*)::text AS cnt FROM students WHERE organization_id = $1`,
    [p.organizationId],
  );
  const prefix = d.intake.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 5) || "STU";
  const code = `${prefix}_${String(Number(countRow?.cnt || 0) + 1).padStart(3, "0")}`;
  const counselorId = p.isCounselorOnly ? p.employeeId : (d.assigned_counselor_id ?? null);
  const id = crypto.randomUUID();

  const row = await queryOne(
    `INSERT INTO students (id, organization_id, branch_id, assigned_counselor_id, student_code, first_name, last_name, email, phone, intake, original_intake, notes)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $10, $11)
     RETURNING *`,
    [
      id,
      p.organizationId,
      d.branch_id ?? p.branchId,
      counselorId,
      code,
      d.first_name,
      d.last_name,
      d.email.toLowerCase(),
      d.phone,
      d.intake,
      d.notes ?? null,
    ],
  );
  await recordAuditEvent({
    organizationId: p.organizationId,
    actorId: p.userId,
    actorEmail: p.email,
    action: "student.created",
    resourceType: "student",
    resourceId: id,
  });
  res.status(201).json(row);
});

studentsRouter.get("/:id", async (req, res) => {
  const id = String(req.params.id);
  const student = await getScopedStudent(id, req.principal!);
  if (!student) {
    res.status(404).json({ detail: "Student not found" });
    return;
  }
  res.json(student);
});

studentsRouter.post("/:id/defer", async (req, res) => {
  const p = req.principal!;
  const id = String(req.params.id);
  const student = await getScopedStudent(id, p);
  if (!student) {
    res.status(404).json({ detail: "Student not found" });
    return;
  }
  const body = z
    .object({
      next_preferred_intake: z.string().min(2),
      deferral_date: z.string().min(8),
      deferral_reason: z.string().optional(),
    })
    .safeParse(req.body);
  if (!body.success) {
    res.status(422).json({ detail: body.error.flatten() });
    return;
  }

  const prevIntake = String(student.intake);
  const updated = await queryOne(
    `UPDATE students
     SET deferred_from_intake = $1,
         next_preferred_intake = $2,
         intake = $2,
         intake_status = 'Deferred Student',
         deferral_date = $3::date,
         deferral_reason = $4,
         version = version + 1,
         updated_at = NOW()
     WHERE id = $5 AND organization_id = $6
     RETURNING *`,
    [
      prevIntake,
      body.data.next_preferred_intake,
      body.data.deferral_date,
      body.data.deferral_reason ?? null,
      student.id,
      p.organizationId,
    ],
  );

  await query(
    `INSERT INTO student_deferral_events (id, organization_id, student_id, deferred_from_intake, next_preferred_intake, deferral_date, deferral_reason, recorded_by_id)
     VALUES ($1, $2, $3, $4, $5, $6::date, $7, $8)`,
    [
      crypto.randomUUID(),
      p.organizationId,
      student.id,
      prevIntake,
      body.data.next_preferred_intake,
      body.data.deferral_date,
      body.data.deferral_reason ?? null,
      p.userId,
    ],
  );
  res.json(updated);
});
