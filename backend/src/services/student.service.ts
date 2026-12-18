import crypto from "node:crypto";
import { queryOne, withTransaction } from "../repositories/db.js";
import type { Principal } from "../types/auth.js";
import { BadRequestError, NotFoundError } from "../utils/errors.js";
import { recordAuditEvent } from "./audit.service.js";

export async function listScopedStudents(
  p: Principal,
  opts: { limit: number; offset: number; search?: string },
) {
  return withTransaction(async (tx) => {
    const params: unknown[] = [p.organizationId];
    let where = `s.organization_id = $1 AND s.is_archived = FALSE`;

    if (p.isCounselorOnly) {
      params.push(p.employeeId ?? "00000000-0000-0000-0000-000000000000");
      where += ` AND s.assigned_counselor_id = $${params.length}`;
    }
    if (opts.search) {
      params.push(`%${opts.search}%`);
      const idx = params.length;
      where += ` AND (s.first_name ILIKE $${idx} OR s.last_name ILIKE $${idx} OR s.email ILIKE $${idx} OR s.student_code ILIKE $${idx})`;
    }

    const countRow = await tx.queryOne<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM students s WHERE ${where}`,
      params,
    );
    params.push(opts.limit, opts.offset);
    const items = await tx.query(
      `SELECT s.* FROM students s WHERE ${where} ORDER BY s.created_at DESC LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );
    return { items, total: Number(countRow?.cnt || 0), limit: opts.limit, offset: opts.offset };
  }, p);
}

export async function getStudentById(p: Principal, studentId: string) {
  return withTransaction(
    (tx) =>
      tx.queryOne(
        `SELECT * FROM students WHERE id = $1 AND organization_id = $2 AND is_archived = FALSE`,
        [studentId, p.organizationId],
      ),
    p,
  );
}

export async function createStudent(
  p: Principal,
  input: {
    first_name: string;
    last_name: string;
    email: string;
    phone: string;
    intake: string;
    branch_id?: string;
    assigned_counselor_id?: string;
    notes?: string;
    extra_metadata?: Record<string, unknown>;
  },
  meta: { requestId?: string; ipAddress?: string; userAgent?: string },
) {
  const counselorId = p.isCounselorOnly ? p.employeeId : (input.assigned_counselor_id ?? null);
  const id = crypto.randomUUID();

  const row = await withTransaction(async (tx) => {
    const prefix =
      input.intake
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, "")
        .slice(0, 5) || "STU";
    // Serialize per-(organization, prefix) inside the transaction so concurrent
    // same-prefix submissions never collide on student_code.
    await tx.query(
      `SELECT pg_advisory_xact_lock(hashtext($1 || ':' || $2))`,
      [p.organizationId, prefix],
    );
    const maxRow = await tx.queryOne<{ max_seq: string | null }>(
      `SELECT MAX(CAST(SUBSTRING(student_code FROM '_([0-9]+)$') AS INTEGER))::text AS max_seq
       FROM students
       WHERE organization_id = $1 AND student_code LIKE $2`,
      [p.organizationId, `${prefix}_%`],
    );
    const nextSeq = Number(maxRow?.max_seq || 0) + 1;
    const code = `${prefix}_${String(nextSeq).padStart(3, "0")}`;

    const student = await tx.queryOne(
      `INSERT INTO students (
         id, organization_id, branch_id, assigned_counselor_id, student_code,
         first_name, last_name, email, phone, intake, original_intake, notes, extra_metadata
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $10, $11, $12::jsonb)
       RETURNING *`,
      [
        id,
        p.organizationId,
        input.branch_id ?? p.branchId,
        counselorId,
        code,
        input.first_name,
        input.last_name,
        input.email.toLowerCase(),
        input.phone,
        input.intake,
        input.notes ?? null,
        JSON.stringify(input.extra_metadata ?? {}),
      ],
    );

    if (counselorId) {
      await tx.query(
        `INSERT INTO student_assignments (id, organization_id, student_id, employee_id, assigned_by_user_id, is_active)
         VALUES ($1, $2, $3, $4, $5, TRUE)`,
        [crypto.randomUUID(), p.organizationId, id, counselorId, p.userId],
      );
    }

    return student;
  }, p);

  await recordAuditEvent({
    organizationId: p.organizationId,
    actorId: p.userId,
    actorEmail: p.email,
    actorRole: [...p.roles].join(","),
    action: "student.created",
    resourceType: "student",
    resourceId: id,
    requestId: meta.requestId,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  return row;
}

export async function assignStudentCounselor(
  p: Principal,
  studentId: string,
  employeeId: string,
  notes: string | undefined,
  meta: { requestId?: string; ipAddress?: string; userAgent?: string },
) {
  const emp = await queryOne<{ id: string }>(
    `SELECT id FROM employees WHERE id = $1 AND organization_id = $2 AND is_active = TRUE`,
    [employeeId, p.organizationId],
  );
  if (!emp) throw new BadRequestError("Target counselor not found or inactive");

  const updated = await withTransaction(async (tx) => {
    const existing = await tx.queryOne<{ id: string; assigned_counselor_id: string | null }>(
      `SELECT id, assigned_counselor_id FROM students WHERE id = $1 AND organization_id = $2 AND is_archived = FALSE`,
      [studentId, p.organizationId],
    );
    if (!existing) throw new NotFoundError("Student not found");

    await tx.query(
      `UPDATE student_assignments
       SET is_active = FALSE, unassigned_at = NOW(), updated_at = NOW()
       WHERE student_id = $1 AND is_active = TRUE`,
      [studentId],
    );

    await tx.query(
      `INSERT INTO student_assignments (id, organization_id, student_id, employee_id, assigned_by_user_id, is_active, notes)
       VALUES ($1, $2, $3, $4, $5, TRUE, $6)`,
      [crypto.randomUUID(), p.organizationId, studentId, employeeId, p.userId, notes ?? null],
    );

    const row = await tx.queryOne(
      `UPDATE students
       SET assigned_counselor_id = $1, version = version + 1, updated_at = NOW()
       WHERE id = $2 AND organization_id = $3
       RETURNING *`,
      [employeeId, studentId, p.organizationId],
    );

    await tx.query(
      `UPDATE applications SET assigned_counselor_id = $1, updated_at = NOW()
       WHERE student_id = $2 AND organization_id = $3`,
      [employeeId, studentId, p.organizationId],
    );

    return { row, previousCounselorId: existing.assigned_counselor_id };
  }, p);

  await recordAuditEvent({
    organizationId: p.organizationId,
    actorId: p.userId,
    actorEmail: p.email,
    actorRole: [...p.roles].join(","),
    action: "student.assigned",
    resourceType: "student",
    resourceId: studentId,
    requestId: meta.requestId,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
    changedFields: {
      previous_counselor_id: updated.previousCounselorId,
      assigned_counselor_id: employeeId,
    },
  });

  return updated.row;
}

export async function updateStudent(
  p: Principal,
  studentId: string,
  input: {
    first_name?: string;
    last_name?: string;
    email?: string;
    phone?: string;
    intake?: string;
    intake_status?: string;
    visa_status?: string;
    notes?: string | null;
    extra_metadata?: Record<string, unknown>;
  },
  meta: { requestId?: string; ipAddress?: string; userAgent?: string },
) {
  const row = await withTransaction(async (tx) => {
    const existing = await tx.queryOne<{ id: string }>(
      `SELECT id FROM students WHERE id = $1 AND organization_id = $2 AND is_archived = FALSE`,
      [studentId, p.organizationId],
    );
    if (!existing) throw new NotFoundError("Student not found");

    const sets: string[] = [];
    const params: unknown[] = [];
    const pushField = (col: string, val: unknown, cast = "") => {
      params.push(val);
      sets.push(`${col} = $${params.length}${cast}`);
    };

    if (input.first_name !== undefined) pushField("first_name", input.first_name);
    if (input.last_name !== undefined) pushField("last_name", input.last_name);
    if (input.email !== undefined) pushField("email", input.email.toLowerCase());
    if (input.phone !== undefined) pushField("phone", input.phone);
    if (input.intake !== undefined) pushField("intake", input.intake);
    if (input.intake_status !== undefined) pushField("intake_status", input.intake_status);
    if (input.visa_status !== undefined) pushField("visa_status", input.visa_status);
    if (input.notes !== undefined) pushField("notes", input.notes);
    if (input.extra_metadata !== undefined) {
      params.push(JSON.stringify(input.extra_metadata));
      sets.push(
        `extra_metadata = COALESCE(extra_metadata, '{}'::jsonb) || $${params.length}::jsonb`,
      );
    }

    sets.push(`version = version + 1`, `updated_at = NOW()`);
    params.push(studentId, p.organizationId);

    return tx.queryOne(
      `UPDATE students
       SET ${sets.join(", ")}
       WHERE id = $${params.length - 1} AND organization_id = $${params.length} AND is_archived = FALSE
       RETURNING *`,
      params,
    );
  }, p);

  await recordAuditEvent({
    organizationId: p.organizationId,
    actorId: p.userId,
    actorEmail: p.email,
    actorRole: [...p.roles].join(","),
    action: "student.updated",
    resourceType: "student",
    resourceId: studentId,
    changedFields: { fields: Object.keys(input) },
    requestId: meta.requestId,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  return row;
}

export async function archiveStudent(
  p: Principal,
  studentId: string,
  meta: { requestId?: string; ipAddress?: string; userAgent?: string },
) {
  const archived = await withTransaction(async (tx) => {
    const row = await tx.queryOne(
      `UPDATE students
       SET is_archived = TRUE, version = version + 1, updated_at = NOW()
       WHERE id = $1 AND organization_id = $2 AND is_archived = FALSE
       RETURNING id, student_code, is_archived`,
      [studentId, p.organizationId],
    );
    if (!row) throw new NotFoundError("Student not found");
    return row;
  }, p);

  await recordAuditEvent({
    organizationId: p.organizationId,
    actorId: p.userId,
    actorEmail: p.email,
    actorRole: [...p.roles].join(","),
    action: "student.archived",
    resourceType: "student",
    resourceId: studentId,
    requestId: meta.requestId,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  return archived;
}

export async function deferStudentIntake(
  p: Principal,
  studentId: string,
  input: {
    next_preferred_intake: string;
    deferral_date: string;
    deferral_reason?: string;
  },
  meta: { requestId?: string; ipAddress?: string; userAgent?: string },
) {
  const updated = await withTransaction(async (tx) => {
    const student = await tx.queryOne<{ id: string; intake: string }>(
      `SELECT id, intake FROM students WHERE id = $1 AND organization_id = $2 AND is_archived = FALSE`,
      [studentId, p.organizationId],
    );
    if (!student) throw new NotFoundError("Student not found");

    const row = await tx.queryOne(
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
        student.intake,
        input.next_preferred_intake,
        input.deferral_date,
        input.deferral_reason ?? null,
        student.id,
        p.organizationId,
      ],
    );

    await tx.query(
      `INSERT INTO student_deferral_events (
         id, organization_id, student_id, deferred_from_intake,
         next_preferred_intake, deferral_date, deferral_reason, recorded_by_id
       )
       VALUES ($1, $2, $3, $4, $5, $6::date, $7, $8)`,
      [
        crypto.randomUUID(),
        p.organizationId,
        student.id,
        student.intake,
        input.next_preferred_intake,
        input.deferral_date,
        input.deferral_reason ?? null,
        p.userId,
      ],
    );

    return { row, previousIntake: student.intake };
  }, p);

  await recordAuditEvent({
    organizationId: p.organizationId,
    actorId: p.userId,
    actorEmail: p.email,
    actorRole: [...p.roles].join(","),
    action: "student.deferred",
    resourceType: "student",
    resourceId: studentId,
    requestId: meta.requestId,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
    changedFields: {
      deferred_from: updated.previousIntake,
      next_preferred_intake: input.next_preferred_intake,
    },
  });

  return updated.row;
}
