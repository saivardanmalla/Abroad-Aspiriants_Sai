import crypto from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { recordAuditEvent } from "../audit.ts";
import { query, queryOne } from "../db/client.ts";
import { requireAuth } from "../middleware/auth.ts";

export const leadsRouter = Router();
leadsRouter.use(requireAuth);

leadsRouter.get("/", async (req, res) => {
  const p = req.principal!;
  const params: unknown[] = [p.organizationId];
  let where = `organization_id = $1`;
  if (p.isCounselorOnly) {
    params.push(p.employeeId ?? "00000000-0000-0000-0000-000000000000");
    where += ` AND assigned_counselor_id = $${params.length}`;
  }
  const rows = await query(`SELECT * FROM leads WHERE ${where} ORDER BY created_at DESC`, params);
  res.json(rows);
});

leadsRouter.post("/", async (req, res) => {
  const p = req.principal!;
  const parsed = z
    .object({
      full_name: z.string().min(1),
      email: z.string().email().optional(),
      phone: z.string().min(5),
      source: z.string().default("Direct Inquiry"),
      priority: z.string().default("Medium"),
      target_country: z.string().optional(),
      target_intake: z.string().optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.flatten() });
    return;
  }
  const d = parsed.data;
  const dup = await queryOne<{ id: string }>(
    `SELECT id FROM leads WHERE organization_id = $1 AND (phone = $2 OR ($3::text IS NOT NULL AND email = $3))`,
    [p.organizationId, d.phone, d.email?.toLowerCase() ?? null],
  );
  if (dup) {
    res.status(409).json({ detail: `Duplicate lead detected (${dup.id})` });
    return;
  }

  const id = crypto.randomUUID();
  const lead = await queryOne(
    `INSERT INTO leads (id, organization_id, branch_id, assigned_counselor_id, full_name, email, phone, source, priority, target_country, target_intake)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING *`,
    [
      id,
      p.organizationId,
      p.branchId,
      p.isCounselorOnly ? p.employeeId : null,
      d.full_name,
      d.email?.toLowerCase() ?? null,
      d.phone,
      d.source,
      d.priority,
      d.target_country ?? null,
      d.target_intake ?? null,
    ],
  );
  await recordAuditEvent({
    organizationId: p.organizationId,
    actorId: p.userId,
    actorEmail: p.email,
    action: "lead.created",
    resourceType: "lead",
    resourceId: id,
  });
  res.status(201).json(lead);
});

leadsRouter.post("/:id/convert", async (req, res) => {
  const p = req.principal!;
  const lead = await queryOne<{
    id: string;
    full_name: string;
    email: string | null;
    phone: string;
    target_intake: string | null;
    branch_id: string | null;
    assigned_counselor_id: string | null;
    converted_student_id: string | null;
  }>(`SELECT * FROM leads WHERE id = $1 AND organization_id = $2`, [req.params.id, p.organizationId]);
  if (!lead) {
    res.status(404).json({ detail: "Lead not found" });
    return;
  }
  if (lead.converted_student_id) {
    res.json({ student_id: lead.converted_student_id, already_converted: true });
    return;
  }

  const [firstName, ...rest] = lead.full_name.trim().split(" ");
  const studentId = crypto.randomUUID();
  await query(
    `INSERT INTO students (id, organization_id, branch_id, assigned_counselor_id, student_code, first_name, last_name, email, phone, intake)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [
      studentId,
      p.organizationId,
      lead.branch_id,
      lead.assigned_counselor_id,
      `LEAD_${lead.id.slice(0, 6).toUpperCase()}`,
      firstName,
      rest.join(" ") || "-",
      lead.email || `${lead.id.slice(0, 8)}@placeholder.local`,
      lead.phone,
      lead.target_intake || "Sep 2027",
    ],
  );
  await query(
    `UPDATE leads SET converted_student_id = $1, stage = 'Converted', updated_at = NOW() WHERE id = $2`,
    [studentId, lead.id],
  );
  res.status(201).json({ student_id: studentId, lead_id: lead.id });
});
