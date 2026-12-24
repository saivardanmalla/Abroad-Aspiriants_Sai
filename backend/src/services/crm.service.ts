import crypto from "node:crypto";
import { COLLECTIONS, getCollection, stripId, stripIds } from "../repositories/db.js";
import type { Principal } from "../types/auth.js";
import { ConflictError, ForbiddenError, NotFoundError } from "../utils/errors.js";
import { recordAuditEvent } from "./audit.service.js";

export async function listScopedApplications(p: Principal) {
  const col = await getCollection(COLLECTIONS.applications);
  const filter: Record<string, unknown> = { organization_id: p.organizationId };
  if (p.isCounselorOnly) {
    filter.assigned_counselor_id = p.employeeId ?? "00000000-0000-0000-0000-000000000000";
  }
  const rows = await col.find(filter, { projection: { _id: 0 } }).sort({ created_at: -1 }).toArray();
  return stripIds(rows);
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
  const [studentsCol, appsCol, historyCol] = await Promise.all([
    getCollection<{ id: string; assigned_counselor_id: string | null }>(COLLECTIONS.students),
    getCollection(COLLECTIONS.applications),
    getCollection(COLLECTIONS.applicationStatusHistory),
  ]);

  const student = await studentsCol.findOne(
    { id: input.student_id, organization_id: p.organizationId, is_archived: false },
    { projection: { _id: 0, id: 1, assigned_counselor_id: 1 } },
  );
  if (!student) throw new NotFoundError("Student not found");

  const id = crypto.randomUUID();
  const ref = `APP-${id.slice(0, 8).toUpperCase()}`;
  const now = new Date();

  const appDoc = {
    id,
    organization_id: p.organizationId,
    student_id: student.id,
    university_id: input.university_id,
    program_id: input.program_id ?? null,
    assigned_counselor_id: student.assigned_counselor_id,
    application_ref: ref,
    intake: input.intake,
    process_type: input.process_type,
    status: "Added newly",
    deadline_date: null,
    submitted_at: null,
    notes: input.notes ?? null,
    created_at: now,
    updated_at: now,
  };
  await appsCol.insertOne({ ...appDoc });

  await historyCol.insertOne({
    id: crypto.randomUUID(),
    organization_id: p.organizationId,
    application_id: id,
    from_status: null,
    to_status: "Added newly",
    changed_by_id: p.userId,
    comment: "Application created",
    created_at: now,
    updated_at: now,
  });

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

  return stripId(appDoc);
}

export async function updateApplicationStatus(
  p: Principal,
  applicationId: string,
  input: { status: string; comment?: string },
  meta: { requestId?: string; ipAddress?: string; userAgent?: string },
) {
  const [appsCol, historyCol] = await Promise.all([
    getCollection<{ id: string; status: string }>(COLLECTIONS.applications),
    getCollection(COLLECTIONS.applicationStatusHistory),
  ]);

  const appRow = await appsCol.findOne(
    { id: applicationId, organization_id: p.organizationId },
    { projection: { _id: 0, id: 1, status: 1 } },
  );
  if (!appRow) throw new NotFoundError("Application not found");

  const now = new Date();
  const updated = await appsCol.findOneAndUpdate(
    { id: appRow.id },
    { $set: { status: input.status, updated_at: now } },
    { returnDocument: "after", projection: { _id: 0 } },
  );

  await historyCol.insertOne({
    id: crypto.randomUUID(),
    organization_id: p.organizationId,
    application_id: appRow.id,
    from_status: appRow.status,
    to_status: input.status,
    changed_by_id: p.userId,
    comment: input.comment ?? null,
    created_at: now,
    updated_at: now,
  });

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
    changedFields: { from_status: appRow.status, to_status: input.status },
  });

  return stripId(updated as Record<string, unknown> | null);
}

export async function listScopedLeads(p: Principal) {
  const col = await getCollection(COLLECTIONS.leads);
  const filter: Record<string, unknown> = { organization_id: p.organizationId };
  if (p.isCounselorOnly) {
    filter.assigned_counselor_id = p.employeeId ?? "00000000-0000-0000-0000-000000000000";
  }
  const rows = await col.find(filter, { projection: { _id: 0 } }).sort({ created_at: -1 }).toArray();
  return stripIds(rows);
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
  const leadsCol = await getCollection<{ id: string }>(COLLECTIONS.leads);
  const normalizedEmail = input.email?.toLowerCase() ?? null;
  const dupFilter: Record<string, unknown> = {
    organization_id: p.organizationId,
    $or: normalizedEmail
      ? [{ phone: input.phone }, { email: normalizedEmail }]
      : [{ phone: input.phone }],
  };
  const dup = await leadsCol.findOne(dupFilter, { projection: { _id: 0, id: 1 } });
  if (dup) throw new ConflictError(`Duplicate lead detected (${dup.id})`);

  const id = crypto.randomUUID();
  const counselorId = p.isCounselorOnly ? p.employeeId : (input.assigned_counselor_id ?? null);
  const now = new Date();

  const leadDoc = {
    id,
    organization_id: p.organizationId,
    branch_id: p.branchId,
    assigned_counselor_id: counselorId,
    converted_student_id: null,
    full_name: input.full_name,
    email: normalizedEmail,
    phone: input.phone,
    source: input.source,
    stage: "New Lead",
    priority: input.priority,
    target_country: input.target_country ?? null,
    target_intake: input.target_intake ?? null,
    next_follow_up_at: null,
    notes: null,
    created_at: now,
    updated_at: now,
  };
  await leadsCol.insertOne({ ...leadDoc } as never);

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

  return stripId(leadDoc);
}

export async function convertLead(p: Principal, leadId: string) {
  const [leadsCol, studentsCol, assignmentsCol] = await Promise.all([
    getCollection<{
      id: string;
      full_name: string;
      email: string | null;
      phone: string;
      target_intake: string | null;
      branch_id: string | null;
      assigned_counselor_id: string | null;
      converted_student_id: string | null;
    }>(COLLECTIONS.leads),
    getCollection(COLLECTIONS.students),
    getCollection(COLLECTIONS.studentAssignments),
  ]);

  const lead = await leadsCol.findOne(
    { id: leadId, organization_id: p.organizationId },
    { projection: { _id: 0 } },
  );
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
  const now = new Date();

  await studentsCol.insertOne({
    id: studentId,
    organization_id: p.organizationId,
    branch_id: lead.branch_id,
    assigned_counselor_id: counselorId,
    student_code: `LEAD_${lead.id.slice(0, 6).toUpperCase()}`,
    first_name: firstName || "Student",
    last_name: rest.join(" ") || "-",
    email: lead.email || `${lead.id.slice(0, 8)}@placeholder.local`,
    phone: lead.phone,
    intake: lead.target_intake || "Sep 2027",
    intake_status: "Current Intake Student",
    original_intake: lead.target_intake || "Sep 2027",
    visa_status: "Not Started",
    extra_metadata: {},
    version: 1,
    is_archived: false,
    created_at: now,
    updated_at: now,
  });

  if (counselorId) {
    await assignmentsCol.insertOne({
      id: crypto.randomUUID(),
      organization_id: p.organizationId,
      student_id: studentId,
      employee_id: counselorId,
      assigned_by_user_id: p.userId,
      is_active: true,
      assigned_at: now,
      unassigned_at: null,
      notes: null,
      created_at: now,
      updated_at: now,
    });
  }

  await leadsCol.updateOne(
    { id: lead.id },
    { $set: { converted_student_id: studentId, stage: "Converted", updated_at: now } },
  );

  return { student_id: studentId, lead_id: lead.id };
}

export async function listUniversities(p: Principal) {
  const col = await getCollection(COLLECTIONS.universities);
  const rows = await col
    .find({ organization_id: p.organizationId }, { projection: { _id: 0 } })
    .toArray();
  // Sort ascending by ranking with nulls last
  rows.sort((a, b) => {
    const ra = a.ranking === null || a.ranking === undefined ? Number.POSITIVE_INFINITY : Number(a.ranking);
    const rb = b.ranking === null || b.ranking === undefined ? Number.POSITIVE_INFINITY : Number(b.ranking);
    return ra - rb;
  });
  return stripIds(rows);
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
  const col = await getCollection(COLLECTIONS.universities);
  const now = new Date();
  const doc = {
    id: crypto.randomUUID(),
    organization_id: p.organizationId,
    name: input.name,
    country: input.country,
    city: input.city ?? null,
    ranking: input.ranking ?? null,
    ranking_source: input.ranking_source ?? null,
    ranking_updated_at: null,
    is_partner: input.is_partner,
    website_url: input.website_url ?? null,
    required_documents: [],
    created_at: now,
    updated_at: now,
  };
  await col.insertOne({ ...doc });
  return stripId(doc);
}

export async function evaluateStudentEligibility(p: Principal, studentId: string) {
  const [qualsCol, scoresCol, univCol, progCol, reqCol] = await Promise.all([
    getCollection<{ cgpa: number | string | null; backlogs: number }>(
      COLLECTIONS.studentQualifications,
    ),
    getCollection<{ test_type: string; overall_score: number | string }>(
      COLLECTIONS.studentTestScores,
    ),
    getCollection<{ id: string; name: string; country: string }>(COLLECTIONS.universities),
    getCollection<{ id: string; university_id: string; name: string }>(
      COLLECTIONS.universityPrograms,
    ),
    getCollection<{
      program_id: string;
      min_cgpa: number | string | null;
      min_ielts: number | string | null;
      max_backlogs: number | null;
    }>(COLLECTIONS.eligibilityRequirements),
  ]);

  const [quals, scores, universities] = await Promise.all([
    qualsCol.find({ student_id: studentId, organization_id: p.organizationId }).toArray(),
    scoresCol.find({ student_id: studentId, organization_id: p.organizationId }).toArray(),
    univCol.find({ organization_id: p.organizationId }).toArray(),
  ]);

  const univMap = new Map(universities.map((u) => [u.id, u]));
  const univIds = universities.map((u) => u.id);
  const programs =
    univIds.length > 0 ? await progCol.find({ university_id: { $in: univIds } }).toArray() : [];
  const progIds = programs.map((pr) => pr.id);
  const reqs =
    progIds.length > 0 ? await reqCol.find({ program_id: { $in: progIds } }).toArray() : [];
  const reqMap = new Map(reqs.map((r) => [r.program_id, r]));

  const bestCgpa = quals.reduce((m, q) => (q.cgpa && Number(q.cgpa) > m ? Number(q.cgpa) : m), 0);
  const totalBacklogs = quals.reduce((s, q) => s + Number(q.backlogs || 0), 0);
  const ielts = scores
    .filter((s) => s.test_type.toUpperCase() === "IELTS")
    .reduce((m, s) => Math.max(m, Number(s.overall_score)), 0);

  const recommendations = [];
  for (const prog of programs) {
    const univ = univMap.get(prog.university_id);
    if (!univ) continue;
    const req = reqMap.get(prog.id);
    let gaps = 0;
    const reasons: string[] = [];
    if (req?.min_cgpa && bestCgpa > 0) {
      if (bestCgpa >= Number(req.min_cgpa)) reasons.push(`CGPA ${bestCgpa} meets ${req.min_cgpa}`);
      else {
        gaps++;
        reasons.push(`CGPA ${bestCgpa} below ${req.min_cgpa}`);
      }
    }
    if (req?.min_ielts && ielts > 0) {
      if (ielts >= Number(req.min_ielts)) reasons.push(`IELTS ${ielts} meets ${req.min_ielts}`);
      else {
        gaps++;
        reasons.push(`IELTS ${ielts} below ${req.min_ielts}`);
      }
    }
    if (req?.max_backlogs !== null && req?.max_backlogs !== undefined && totalBacklogs > req.max_backlogs) {
      gaps++;
      reasons.push(`Backlogs (${totalBacklogs}) exceed ${req.max_backlogs}`);
    }
    if (gaps > 1) continue;
    const category =
      gaps === 1 ? "Ambitious" : bestCgpa >= Number(req?.min_cgpa || 0) + 0.5 ? "Safe" : "Moderate";
    recommendations.push({
      university_id: univ.id,
      university_name: univ.name,
      country: univ.country,
      program_id: prog.id,
      program_name: prog.name,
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
  const [visaCol, studentsCol] = await Promise.all([
    getCollection(COLLECTIONS.visaApplications),
    getCollection<{ id: string }>(COLLECTIONS.students),
  ]);

  const filter: Record<string, unknown> = { organization_id: p.organizationId };
  if (p.isCounselorOnly) {
    const empId = p.employeeId ?? "00000000-0000-0000-0000-000000000000";
    const assignedStudents = await studentsCol
      .find(
        { organization_id: p.organizationId, assigned_counselor_id: empId },
        { projection: { _id: 0, id: 1 } },
      )
      .toArray();
    const studentIds = assignedStudents.map((s) => s.id);
    if (studentIds.length === 0) return [];
    filter.student_id = { $in: studentIds };
  }

  const rows = await visaCol
    .find(filter, { projection: { _id: 0 } })
    .sort({ created_at: -1 })
    .toArray();
  return stripIds(rows);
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
  const col = await getCollection(COLLECTIONS.visaApplications);
  const now = new Date();
  const doc = {
    id: crypto.randomUUID(),
    organization_id: p.organizationId,
    student_id: input.student_id,
    country: input.country,
    visa_type: input.visa_type,
    reference_number: input.reference_number ?? null,
    status: "Checklist Pending",
    biometrics_status: "Pending",
    interview_prep_status: "Pending",
    decision: null,
    checklist: input.checklist,
    travel_checklist: [],
    created_at: now,
    updated_at: now,
  };
  await col.insertOne({ ...doc });
  return stripId(doc);
}

export async function getScopedDashboard(p: Principal) {
  const orgId = p.organizationId;
  const empId = p.employeeId ?? "00000000-0000-0000-0000-000000000000";

  const [studentsCol, leadsCol, appsCol, visaCol, docsCol, paymentsCol] = await Promise.all([
    getCollection<{ id: string }>(COLLECTIONS.students),
    getCollection(COLLECTIONS.leads),
    getCollection(COLLECTIONS.applications),
    getCollection(COLLECTIONS.visaApplications),
    getCollection(COLLECTIONS.documents),
    getCollection<{ amount: number | string; paid_amount: number | string; status: string }>(
      COLLECTIONS.payments,
    ),
  ]);

  if (p.isAdmin) {
    const [students, leads, apps, admissions, visas, docs, paymentRows] = await Promise.all([
      studentsCol.countDocuments({ organization_id: orgId, is_archived: false }),
      leadsCol.countDocuments({ organization_id: orgId, stage: { $nin: ["Converted", "Closed"] } }),
      appsCol.countDocuments({
        organization_id: orgId,
        status: {
          $in: [
            "Added newly",
            "New",
            "Draft",
            "Documents Pending",
            "Ready for Submission",
            "Submitted",
            "Under Review",
          ],
        },
      }),
      appsCol.countDocuments({
        organization_id: orgId,
        status: {
          $in: [
            "Offered",
            "Conditional Offer",
            "Unconditional Offer",
            "Accepted",
            "Enrollment Completed",
          ],
        },
      }),
      visaCol.countDocuments({ organization_id: orgId, decision: "Approved" }),
      docsCol.countDocuments({
        organization_id: orgId,
        status: { $in: ["Uploaded", "Under Review"] },
      }),
      paymentsCol
        .find({ organization_id: orgId }, { projection: { _id: 0, amount: 1, paid_amount: 1, status: 1 } })
        .toArray(),
    ]);

    let paid = 0;
    let billed = 0;
    for (const row of paymentRows) {
      paid += Number(row.paid_amount || 0);
      if (row.status !== "Refunded") {
        billed += Number(row.amount || 0);
      }
    }

    return {
      scope: "organization",
      total_students: students,
      active_leads: leads,
      pending_applications: apps,
      successful_admissions: admissions,
      visa_approvals: visas,
      pending_document_verifications: docs,
      total_revenue: paid,
      outstanding_payments: Math.max(0, billed - paid),
    };
  }

  const assignedStudents = await studentsCol
    .find({ organization_id: orgId, assigned_counselor_id: empId }, { projection: { _id: 0, id: 1 } })
    .toArray();
  const studentIds = assignedStudents.map((s) => s.id);

  const [students, leads, apps, docs] = await Promise.all([
    studentsCol.countDocuments({
      organization_id: orgId,
      assigned_counselor_id: empId,
      is_archived: false,
    }),
    leadsCol.countDocuments({
      organization_id: orgId,
      assigned_counselor_id: empId,
      stage: { $nin: ["Converted", "Closed"] },
    }),
    appsCol.countDocuments({ organization_id: orgId, assigned_counselor_id: empId }),
    studentIds.length > 0
      ? docsCol.countDocuments({
          organization_id: orgId,
          student_id: { $in: studentIds },
          status: { $in: ["Uploaded", "Under Review"] },
        })
      : Promise.resolve(0),
  ]);

  return {
    scope: "assigned",
    total_students: students,
    active_leads: leads,
    pending_applications: apps,
    pending_document_verifications: docs,
  };
}

export async function listAuditLogs(p: Principal, limit = 100) {
  const col = await getCollection(COLLECTIONS.auditLogs);
  const rows = await col
    .find({ organization_id: p.organizationId }, { projection: { _id: 0 } })
    .sort({ created_at: -1 })
    .limit(Math.min(200, Math.max(1, limit)))
    .toArray();
  return stripIds(rows);
}

export async function deleteLead(
  p: Principal,
  leadId: string,
  meta: { requestId?: string; ipAddress?: string; userAgent?: string },
) {
  const leadsCol = await getCollection<{ id: string; assigned_counselor_id?: string | null }>(
    COLLECTIONS.leads,
  );
  const existing = await leadsCol.findOne(
    { id: leadId, organization_id: p.organizationId },
    { projection: { _id: 0, id: 1, assigned_counselor_id: 1 } },
  );
  if (!existing) throw new NotFoundError("Lead not found");
  if (
    p.isCounselorOnly &&
    existing.assigned_counselor_id &&
    existing.assigned_counselor_id !== p.employeeId
  ) {
    throw new ForbiddenError("You are not authorized to delete this lead");
  }

  await leadsCol.deleteOne({ id: existing.id, organization_id: p.organizationId });

  await recordAuditEvent({
    organizationId: p.organizationId,
    actorId: p.userId,
    actorEmail: p.email,
    actorRole: [...p.roles].join(","),
    action: "lead.deleted",
    resourceType: "lead",
    resourceId: existing.id,
    requestId: meta.requestId,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  return { id: existing.id, deleted: true };
}

export async function deleteApplication(
  p: Principal,
  applicationId: string,
  meta: { requestId?: string; ipAddress?: string; userAgent?: string },
) {
  const [appsCol, histCol] = await Promise.all([
    getCollection<{ id: string; student_id: string }>(COLLECTIONS.applications),
    getCollection(COLLECTIONS.applicationStatusHistory),
  ]);
  const existing = await appsCol.findOne(
    { id: applicationId, organization_id: p.organizationId },
    { projection: { _id: 0, id: 1, student_id: 1 } },
  );
  if (!existing) throw new NotFoundError("Application not found");

  await Promise.all([
    histCol.deleteMany({ application_id: existing.id, organization_id: p.organizationId }),
    appsCol.deleteOne({ id: existing.id, organization_id: p.organizationId }),
  ]);

  await recordAuditEvent({
    organizationId: p.organizationId,
    actorId: p.userId,
    actorEmail: p.email,
    actorRole: [...p.roles].join(","),
    action: "application.deleted",
    resourceType: "application",
    resourceId: existing.id,
    requestId: meta.requestId,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
    metadata: { student_id: existing.student_id },
  });

  return { id: existing.id, deleted: true };
}

export async function deleteUniversity(
  p: Principal,
  universityId: string,
  meta: { requestId?: string; ipAddress?: string; userAgent?: string },
) {
  const [univCol, progCol, appsCol] = await Promise.all([
    getCollection<{ id: string; name?: string }>(COLLECTIONS.universities),
    getCollection(COLLECTIONS.universityPrograms),
    getCollection(COLLECTIONS.applications),
  ]);
  const existing = await univCol.findOne(
    { id: universityId, organization_id: p.organizationId },
    { projection: { _id: 0, id: 1, name: 1 } },
  );
  if (!existing) throw new NotFoundError("University not found");

  const refCount = await appsCol.countDocuments({
    organization_id: p.organizationId,
    university_id: existing.id,
  });
  if (refCount > 0) {
    throw new ConflictError(
      `Cannot delete university while ${refCount} student ${refCount === 1 ? "application references" : "applications reference"} it.`,
    );
  }

  await Promise.all([
    progCol.deleteMany({ university_id: existing.id, organization_id: p.organizationId }),
    univCol.deleteOne({ id: existing.id, organization_id: p.organizationId }),
  ]);

  await recordAuditEvent({
    organizationId: p.organizationId,
    actorId: p.userId,
    actorEmail: p.email,
    actorRole: [...p.roles].join(","),
    action: "university.deleted",
    resourceType: "university",
    resourceId: existing.id,
    requestId: meta.requestId,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  return { id: existing.id, deleted: true };
}
