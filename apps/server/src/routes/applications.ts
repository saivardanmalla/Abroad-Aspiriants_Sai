import crypto from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { recordAuditEvent } from "../audit.ts";
import { query, queryOne } from "../db/client.ts";
import { requireAuth } from "../middleware/auth.ts";

export const applicationsRouter = Router();
applicationsRouter.use(requireAuth);

const VALID_STATUSES = new Set([
  "Draft",
  "Documents Pending",
  "Ready for Submission",
  "Submitted",
  "Under Review",
  "Conditional Offer",
  "Unconditional Offer",
  "Accepted",
  "Enrollment Completed",
  "Rejected",
  "Withdrawn",
  "Deferred",
]);

applicationsRouter.get("/", async (req, res) => {
  const p = req.principal!;
  const params: unknown[] = [p.organizationId];
  let where = `organization_id = $1`;
  if (p.isCounselorOnly) {
    params.push(p.employeeId ?? "00000000-0000-0000-0000-000000000000");
    where += ` AND assigned_counselor_id = $${params.length}`;
  }
  const rows = await query(`SELECT * FROM applications WHERE ${where} ORDER BY created_at DESC`, params);
  res.json(rows);
});

applicationsRouter.post("/", async (req, res) => {
  const p = req.principal!;
  const parsed = z
    .object({
      student_id: z.string().uuid(),
      university_id: z.string().uuid(),
      program_id: z.string().uuid().optional(),
      intake: z.string().min(2),
      process_type: z.string().default("University"),
      notes: z.string().optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.flatten() });
    return;
  }
  const d = parsed.data;
  const student = await queryOne<{ id: string; assigned_counselor_id: string | null }>(
    `SELECT id, assigned_counselor_id FROM students WHERE id = $1 AND organization_id = $2`,
    [d.student_id, p.organizationId],
  );
  if (!student) {
    res.status(404).json({ detail: "Student not found" });
    return;
  }
  if (p.isCounselorOnly && student.assigned_counselor_id !== p.employeeId) {
    res.status(403).json({ detail: "Not assigned to this student" });
    return;
  }

  const id = crypto.randomUUID();
  const ref = `APP-${id.slice(0, 8).toUpperCase()}`;
  const appRow = await queryOne(
    `INSERT INTO applications (id, organization_id, student_id, university_id, program_id, assigned_counselor_id, application_ref, intake, process_type, status, notes)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'Draft', $10) RETURNING *`,
    [
      id,
      p.organizationId,
      student.id,
      d.university_id,
      d.program_id ?? null,
      student.assigned_counselor_id,
      ref,
      d.intake,
      d.process_type,
      d.notes ?? null,
    ],
  );
  await query(
    `INSERT INTO application_status_history (id, organization_id, application_id, from_status, to_status, changed_by_id, comment)
     VALUES ($1, $2, $3, NULL, 'Draft', $4, 'Application created')`,
    [crypto.randomUUID(), p.organizationId, id, p.userId],
  );
  await recordAuditEvent({
    organizationId: p.organizationId,
    actorId: p.userId,
    actorEmail: p.email,
    action: "application.created",
    resourceType: "application",
    resourceId: id,
  });
  res.status(201).json(appRow);
});

applicationsRouter.patch("/:id/status", async (req, res) => {
  const p = req.principal!;
  const statusVal = String(req.body?.status || "");
  if (!VALID_STATUSES.has(statusVal)) {
    res.status(400).json({ detail: "Invalid application status" });
    return;
  }

  const appRow = await queryOne<{ id: string; status: string; assigned_counselor_id: string | null }>(
    `SELECT id, status, assigned_counselor_id FROM applications WHERE id = $1 AND organization_id = $2`,
    [req.params.id, p.organizationId],
  );
  if (!appRow) {
    res.status(404).json({ detail: "Application not found" });
    return;
  }
  if (p.isCounselorOnly && appRow.assigned_counselor_id !== p.employeeId) {
    res.status(403).json({ detail: "Not assigned to this application" });
    return;
  }

  const updated = await queryOne(
    `UPDATE applications SET status = $1, updated_at = NOW() WHERE id = $2 RETURNING *`,
    [statusVal, appRow.id],
  );
  await query(
    `INSERT INTO application_status_history (id, organization_id, application_id, from_status, to_status, changed_by_id, comment)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [crypto.randomUUID(), p.organizationId, appRow.id, appRow.status, statusVal, p.userId, req.body?.comment ?? null],
  );
  res.json(updated);
});
