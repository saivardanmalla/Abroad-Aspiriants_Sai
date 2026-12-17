import crypto from "node:crypto";
import { query, queryOne, withTransaction } from "../repositories/db.js";
import type { Principal } from "../types/auth.js";
import { ConflictError, ForbiddenError, NotFoundError } from "../utils/errors.js";
import { recordAuditEvent } from "./audit.service.js";

export async function listScopedApplications(p: Principal) {
  return withTransaction(async (tx) => {
    const params: unknown[] = [p.organizationId];
    let where = `organization_id = $1`;
    if (p.isCounselorOnly) {
      params.push(p.employeeId ?? "00000000-0000-0000-0000-000000000000");
      where += ` AND assigned_counselor_id = $${params.length}`;
    }
    return tx.query(`SELECT * FROM applications WHERE ${where} ORDER BY created_at DESC`, params);
  }, p);
}

export async function createApplication(
  p: Principal,
  input: {
    student_id: string;
    university_id: string;
    program_id?: string;
    intake: string;
    process_type: string;
    notes?: string;
  },
  meta: { requestId?: string; ipAddress?: string; userAgent?: string },
) {
  const id = crypto.randomUUID();
  const ref = `APP-${id.slice(0, 8).toUpperCase()}`;

  const appRow = await withTransaction(async (tx) => {
    const student = await tx.queryOne<{ id: string; assigned_counselor_id: string | null }>(
      `SELECT id, assigned_counselor_id FROM students WHERE id = $1 AND organization_id = $2 AND is_archived = FALSE`,
      [input.student_id, p.organizationId],
    );
    if (!student) throw new NotFoundError("Student not found");

    const row = await tx.queryOne(
      `INSERT INTO applications (
         id, organization_id, student_id, university_id, program_id,
         assigned_counselor_id, application_ref, intake, process_type, status, notes
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'Added newly', $10)
       RETURNING *`,
      [
        id,
        p.organizationId,
        student.id,
        input.university_id,
        input.program_id ?? null,
        student.assigned_counselor_id,
        ref,
        input.intake,
        input.process_type,
        input.notes ?? null,
      ],
    );

    await tx.query(
      `INSERT INTO application_status_history (id, organization_id, application_id, from_status, to_status, changed_by_id, comment)
       VALUES ($1, $2, $3, NULL, 'Added newly', $4, 'Application created')`,
      [crypto.randomUUID(), p.organizationId, id, p.userId],
    );

    return row;
  }, p);

  await recordAuditEvent({
    organizationId: p.organizationId,
    actorId: p.userId,
    actorEmail: p.email,
    actorRole: [...p.roles].join(","),
    action: "application.created",
    resourceType: "application",
    resourceId: id,
    requestId: meta.requestId,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  return appRow;
}

export async function updateApplicationStatus(
  p: Principal,
  applicationId: string,
  input: { status: string; comment?: string },
  meta: { requestId?: string; ipAddress?: string; userAgent?: string },
) {
  const result = await withTransaction(async (tx) => {
    const appRow = await tx.queryOne<{ id: string; status: string }>(
      `SELECT id, status FROM applications WHERE id = $1 AND organization_id = $2`,
      [applicationId, p.organizationId],
    );
    if (!appRow) throw new NotFoundError("Application not found");

    const updated = await tx.queryOne(
      `UPDATE applications SET status = $1, updated_at = NOW() WHERE id = $2 RETURNING *`,
      [input.status, appRow.id],
    );

    await tx.query(
      `INSERT INTO application_status_history (id, organization_id, application_id, from_status, to_status, changed_by_id, comment)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        crypto.randomUUID(),
        p.organizationId,
        appRow.id,
        appRow.status,
        input.status,
        p.userId,
        input.comment ?? null,
      ],
    );

    return { updated, fromStatus: appRow.status };
  }, p);

  await recordAuditEvent({
    organizationId: p.organizationId,
    actorId: p.userId,
    actorEmail: p.email,
    actorRole: [...p.roles].join(","),
    action: "application.status_updated",
    resourceType: "application",
    resourceId: applicationId,
    requestId: meta.requestId,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
    changedFields: { from_status: result.fromStatus, to_status: input.status },
  });

  return result.updated;
}

export async function listScopedLeads(p: Principal) {
  return withTransaction(async (tx) => {
    const params: unknown[] = [p.organizationId];
    let where = `organization_id = $1`;
    if (p.isCounselorOnly) {
      params.push(p.employeeId ?? "00000000-0000-0000-0000-000000000000");
      where += ` AND assigned_counselor_id = $${params.length}`;
    }
    return tx.query(`SELECT * FROM leads WHERE ${where} ORDER BY created_at DESC`, params);
  }, p);
}

export async function createLead(
  p: Principal,
  input: {
    full_name: string;
    email?: string;
    phone: string;
    source: string;
    priority: string;
    target_country?: string;
    target_intake?: string;
    assigned_counselor_id?: string;
  },
  meta: { requestId?: string; ipAddress?: string; userAgent?: string },
) {
  const dup = await queryOne<{ id: string }>(
    `SELECT id FROM leads WHERE organization_id = $1 AND (phone = $2 OR ($3::text IS NOT NULL AND email = $3))`,
    [p.organizationId, input.phone, input.email?.toLowerCase() ?? null],
  );
  if (dup) throw new ConflictError(`Duplicate lead detected (${dup.id})`);

  const id = crypto.randomUUID();
  const counselorId = p.isCounselorOnly ? p.employeeId : (input.assigned_counselor_id ?? null);

  const lead = await queryOne(
    `INSERT INTO leads (
       id, organization_id, branch_id, assigned_counselor_id, full_name,
       email, phone, source, priority, target_country, target_intake
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
     RETURNING *`,
    [
      id,
      p.organizationId,
      p.branchId,
      counselorId,
      input.full_name,
      input.email?.toLowerCase() ?? null,
      input.phone,
      input.source,
      input.priority,
      input.target_country ?? null,
      input.target_intake ?? null,
    ],
  );

  await recordAuditEvent({
    organizationId: p.organizationId,
    actorId: p.userId,
    actorEmail: p.email,
    actorRole: [...p.roles].join(","),
    action: "lead.created",
    resourceType: "lead",
    resourceId: id,
    requestId: meta.requestId,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  return lead;
}

export async function convertLead(p: Principal, leadId: string) {
  const lead = await queryOne<{
    id: string;
    full_name: string;
    email: string | null;
    phone: string;
    target_intake: string | null;
    branch_id: string | null;
    assigned_counselor_id: string | null;
    converted_student_id: string | null;
  }>(`SELECT * FROM leads WHERE id = $1 AND organization_id = $2`, [leadId, p.organizationId]);
  if (!lead) throw new NotFoundError("Lead not found");

  if (p.isCounselorOnly && lead.assigned_counselor_id !== p.employeeId) {
    throw new ForbiddenError("You are not assigned to this lead");
  }
  if (lead.converted_student_id) {
    return { student_id: lead.converted_student_id, already_converted: true };
  }

  const [firstName, ...rest] = lead.full_name.trim().split(" ");
  const studentId = crypto.randomUUID();
  const counselorId = lead.assigned_counselor_id ?? (p.isCounselorOnly ? p.employeeId : null);

  await withTransaction(async (tx) => {
    await tx.query(
      `INSERT INTO students (
         id, organization_id, branch_id, assigned_counselor_id, student_code,
         first_name, last_name, email, phone, intake
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        studentId,
        p.organizationId,
        lead.branch_id,
        counselorId,
        `LEAD_${lead.id.slice(0, 6).toUpperCase()}`,
        firstName || "Student",
        rest.join(" ") || "-",
        lead.email || `${lead.id.slice(0, 8)}@placeholder.local`,
        lead.phone,
        lead.target_intake || "Sep 2027",
      ],
    );
    if (counselorId) {
      await tx.query(
        `INSERT INTO student_assignments (id, organization_id, student_id, employee_id, assigned_by_user_id, is_active)
         VALUES ($1, $2, $3, $4, $5, TRUE)`,
        [crypto.randomUUID(), p.organizationId, studentId, counselorId, p.userId],
      );
    }
    await tx.query(
      `UPDATE leads SET converted_student_id = $1, stage = 'Converted', updated_at = NOW() WHERE id = $2`,
      [studentId, lead.id],
    );
  }, p);

  return { student_id: studentId, lead_id: lead.id };
}

export async function listUniversities(p: Principal) {
  return query(
    `SELECT * FROM universities WHERE organization_id = $1 ORDER BY ranking ASC NULLS LAST`,
    [p.organizationId],
  );
}

export async function createUniversity(
  p: Principal,
  input: {
    name: string;
    country: string;
    city?: string;
    ranking?: number;
    ranking_source?: string;
    is_partner: boolean;
    website_url?: string;
  },
) {
  return queryOne(
    `INSERT INTO universities (id, organization_id, name, country, city, ranking, ranking_source, is_partner, website_url)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     RETURNING *`,
    [
      crypto.randomUUID(),
      p.organizationId,
      input.name,
      input.country,
      input.city ?? null,
      input.ranking ?? null,
      input.ranking_source ?? null,
      input.is_partner,
      input.website_url ?? null,
    ],
  );
}

export async function evaluateStudentEligibility(p: Principal, studentId: string) {
  const quals = await query<{ cgpa: string | null; backlogs: number }>(
    `SELECT cgpa, backlogs FROM student_qualifications WHERE student_id = $1 AND organization_id = $2`,
    [studentId, p.organizationId],
  );
  const scores = await query<{ test_type: string; overall_score: string }>(
    `SELECT test_type, overall_score FROM student_test_scores WHERE student_id = $1 AND organization_id = $2`,
    [studentId, p.organizationId],
  );
  const programs = await query<{
    program_id: string;
    program_name: string;
    university_id: string;
    university_name: string;
    country: string;
    min_cgpa: string | null;
    min_ielts: string | null;
    max_backlogs: number | null;
  }>(
    `SELECT up.id AS program_id, up.name AS program_name, u.id AS university_id,
            u.name AS university_name, u.country, er.min_cgpa, er.min_ielts, er.max_backlogs
     FROM university_programs up
     JOIN universities u ON u.id = up.university_id
     LEFT JOIN eligibility_requirements er ON er.program_id = up.id
     WHERE u.organization_id = $1`,
    [p.organizationId],
  );

  const bestCgpa = quals.reduce((m, q) => (q.cgpa && Number(q.cgpa) > m ? Number(q.cgpa) : m), 0);
  const totalBacklogs = quals.reduce((s, q) => s + Number(q.backlogs || 0), 0);
  const ielts = scores
    .filter((s) => s.test_type.toUpperCase() === "IELTS")
    .reduce((m, s) => Math.max(m, Number(s.overall_score)), 0);

  const recommendations = [];
  for (const prog of programs) {
    let gaps = 0;
    const reasons: string[] = [];
    if (prog.min_cgpa && bestCgpa > 0) {
      if (bestCgpa >= Number(prog.min_cgpa))
        reasons.push(`CGPA ${bestCgpa} meets ${prog.min_cgpa}`);
      else {
        gaps++;
        reasons.push(`CGPA ${bestCgpa} below ${prog.min_cgpa}`);
      }
    }
    if (prog.min_ielts && ielts > 0) {
      if (ielts >= Number(prog.min_ielts)) reasons.push(`IELTS ${ielts} meets ${prog.min_ielts}`);
      else {
        gaps++;
        reasons.push(`IELTS ${ielts} below ${prog.min_ielts}`);
      }
    }
    if (prog.max_backlogs !== null && totalBacklogs > prog.max_backlogs) {
      gaps++;
      reasons.push(`Backlogs (${totalBacklogs}) exceed ${prog.max_backlogs}`);
    }
    if (gaps > 1) continue;
    const category =
      gaps === 1 ? "Ambitious" : bestCgpa >= Number(prog.min_cgpa || 0) + 0.5 ? "Safe" : "Moderate";
    recommendations.push({
      university_id: prog.university_id,
      university_name: prog.university_name,
      country: prog.country,
      program_id: prog.program_id,
      program_name: prog.program_name,
      category,
      rationale: reasons.join("; ") || "Advisory match; counselor review required.",
    });
  }

  return {
    student_id: studentId,
    advisory_notice:
      "Rule-based eligibility matching is advisory only and does not guarantee admission.",
    recommendations,
  };
}

export async function listScopedVisaApplications(p: Principal) {
  const params: unknown[] = [p.organizationId];
  let where = `v.organization_id = $1`;
  if (p.isCounselorOnly) {
    params.push(p.employeeId ?? "00000000-0000-0000-0000-000000000000");
    where += ` AND s.assigned_counselor_id = $${params.length}`;
  }
  return query(
    `SELECT v.* FROM visa_applications v
     JOIN students s ON s.id = v.student_id
     WHERE ${where}
     ORDER BY v.created_at DESC`,
    params,
  );
}

export async function createVisaApplication(
  p: Principal,
  input: {
    student_id: string;
    country: string;
    visa_type: string;
    reference_number?: string;
    checklist: unknown[];
  },
) {
  return queryOne(
    `INSERT INTO visa_applications (id, organization_id, student_id, country, visa_type, reference_number, checklist)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)
     RETURNING *`,
    [
      crypto.randomUUID(),
      p.organizationId,
      input.student_id,
      input.country,
      input.visa_type,
      input.reference_number ?? null,
      JSON.stringify(input.checklist),
    ],
  );
}

export async function getScopedDashboard(p: Principal) {
  const orgId = p.organizationId;
  const empId = p.employeeId ?? "00000000-0000-0000-0000-000000000000";

  if (p.isAdmin) {
    const [students, leads, apps, admissions, visas, docs, rev] = await Promise.all([
      queryOne<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM students WHERE organization_id = $1 AND is_archived = FALSE`,
        [orgId],
      ),
      queryOne<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM leads WHERE organization_id = $1 AND stage NOT IN ('Converted', 'Closed')`,
        [orgId],
      ),
      queryOne<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM applications WHERE organization_id = $1 AND status IN ('Added newly','New','Draft','Documents Pending','Ready for Submission','Submitted','Under Review')`,
        [orgId],
      ),
      queryOne<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM applications WHERE organization_id = $1 AND status IN ('Offered','Conditional Offer','Unconditional Offer','Accepted','Enrollment Completed')`,
        [orgId],
      ),
      queryOne<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM visa_applications WHERE organization_id = $1 AND decision = 'Approved'`,
        [orgId],
      ),
      queryOne<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM documents WHERE organization_id = $1 AND status IN ('Uploaded','Under Review')`,
        [orgId],
      ),
      queryOne<{ paid: string; billed: string }>(
        `SELECT COALESCE(SUM(paid_amount),0)::text AS paid,
                COALESCE(SUM(CASE WHEN status != 'Refunded' THEN amount ELSE 0 END),0)::text AS billed
         FROM payments WHERE organization_id = $1`,
        [orgId],
      ),
    ]);

    const paid = Number(rev?.paid || 0);
    const billed = Number(rev?.billed || 0);
    return {
      scope: "organization",
      total_students: Number(students?.cnt || 0),
      active_leads: Number(leads?.cnt || 0),
      pending_applications: Number(apps?.cnt || 0),
      successful_admissions: Number(admissions?.cnt || 0),
      visa_approvals: Number(visas?.cnt || 0),
      pending_document_verifications: Number(docs?.cnt || 0),
      total_revenue: paid,
      outstanding_payments: Math.max(0, billed - paid),
    };
  }

  // Counselor-scoped metrics (no org-wide financial totals exposed)
  const [students, leads, apps, docs] = await Promise.all([
    queryOne<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM students WHERE organization_id = $1 AND assigned_counselor_id = $2 AND is_archived = FALSE`,
      [orgId, empId],
    ),
    queryOne<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM leads WHERE organization_id = $1 AND assigned_counselor_id = $2 AND stage NOT IN ('Converted', 'Closed')`,
      [orgId, empId],
    ),
    queryOne<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM applications WHERE organization_id = $1 AND assigned_counselor_id = $2`,
      [orgId, empId],
    ),
    queryOne<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM documents d JOIN students s ON s.id = d.student_id WHERE d.organization_id = $1 AND s.assigned_counselor_id = $2 AND d.status IN ('Uploaded','Under Review')`,
      [orgId, empId],
    ),
  ]);

  return {
    scope: "assigned",
    total_students: Number(students?.cnt || 0),
    active_leads: Number(leads?.cnt || 0),
    pending_applications: Number(apps?.cnt || 0),
    pending_document_verifications: Number(docs?.cnt || 0),
  };
}

export async function listAuditLogs(p: Principal, limit = 100) {
  return query(
    `SELECT * FROM audit_logs WHERE organization_id = $1 ORDER BY created_at DESC LIMIT $2`,
    [p.organizationId, Math.min(200, Math.max(1, limit))],
  );
}
