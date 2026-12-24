import crypto from "node:crypto";
import { COLLECTIONS, getCollection, nextSequence, stripId, stripIds } from "../repositories/db.js";
import type { Principal } from "../types/auth.js";
import { BadRequestError, NotFoundError } from "../utils/errors.js";
import { deleteVaultObject } from "../utils/file-security.js";
import { recordAuditEvent } from "./audit.service.js";

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export async function listScopedStudents(
  p: Principal,
  opts: { limit: number; offset: number; search?: string },
) {
  const studentsCol = await getCollection(COLLECTIONS.students);
  const filter: Record<string, unknown> = {
    organization_id: p.organizationId,
    is_archived: false,
  };

  if (p.isCounselorOnly) {
    filter.assigned_counselor_id = p.employeeId ?? "00000000-0000-0000-0000-000000000000";
  }
  if (opts.search) {
    const re = new RegExp(escapeRegex(opts.search), "i");
    filter.$or = [{ first_name: re }, { last_name: re }, { email: re }, { student_code: re }];
  }

  const [total, items] = await Promise.all([
    studentsCol.countDocuments(filter),
    studentsCol
      .find(filter, { projection: { _id: 0 } })
      .sort({ created_at: -1 })
      .skip(opts.offset)
      .limit(opts.limit)
      .toArray(),
  ]);

  return { items: stripIds(items), total, limit: opts.limit, offset: opts.offset };
}

export async function getStudentById(p: Principal, studentId: string) {
  const studentsCol = await getCollection(COLLECTIONS.students);
  const doc = await studentsCol.findOne(
    { id: studentId, organization_id: p.organizationId, is_archived: false },
    { projection: { _id: 0 } },
  );
  return stripId(doc);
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
  const prefix =
    input.intake
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "")
      .slice(0, 5) || "STU";

  const nextSeq = await nextSequence(`student_code:${p.organizationId}:${prefix}`);
  const code = `${prefix}_${String(nextSeq).padStart(3, "0")}`;
  const now = new Date();

  const studentDoc = {
    id,
    organization_id: p.organizationId,
    branch_id: input.branch_id ?? p.branchId,
    assigned_counselor_id: counselorId,
    student_code: code,
    first_name: input.first_name,
    last_name: input.last_name,
    email: input.email.toLowerCase(),
    phone: input.phone,
    date_of_birth: null,
    nationality: null,
    passport_number: null,
    passport_expiry: null,
    intake: input.intake,
    intake_status: "Current Intake Student",
    original_intake: input.intake,
    deferred_from_intake: null,
    next_preferred_intake: null,
    deferral_date: null,
    deferral_reason: null,
    visa_status: "Not Started",
    notes: input.notes ?? null,
    extra_metadata: input.extra_metadata ?? {},
    version: 1,
    is_archived: false,
    created_at: now,
    updated_at: now,
  };

  const studentsCol = await getCollection(COLLECTIONS.students);
  await studentsCol.insertOne({ ...studentDoc });

  if (counselorId) {
    const assignmentsCol = await getCollection(COLLECTIONS.studentAssignments);
    await assignmentsCol.insertOne({
      id: crypto.randomUUID(),
      organization_id: p.organizationId,
      student_id: id,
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

  return stripId(studentDoc);
}

export async function assignStudentCounselor(
  p: Principal,
  studentId: string,
  employeeId: string,
  notes: string | undefined,
  meta: { requestId?: string; ipAddress?: string; userAgent?: string },
) {
  const [employeesCol, studentsCol, assignmentsCol, applicationsCol] = await Promise.all([
    getCollection(COLLECTIONS.employees),
    getCollection<{ id: string; assigned_counselor_id: string | null }>(COLLECTIONS.students),
    getCollection(COLLECTIONS.studentAssignments),
    getCollection(COLLECTIONS.applications),
  ]);

  const emp = await employeesCol.findOne({
    id: employeeId,
    organization_id: p.organizationId,
    is_active: true,
  });
  if (!emp) throw new BadRequestError("Target counselor not found or inactive");

  const existing = await studentsCol.findOne(
    { id: studentId, organization_id: p.organizationId, is_archived: false },
    { projection: { _id: 0, id: 1, assigned_counselor_id: 1 } },
  );
  if (!existing) throw new NotFoundError("Student not found");

  const now = new Date();
  await assignmentsCol.updateMany(
    { student_id: studentId, is_active: true },
    { $set: { is_active: false, unassigned_at: now, updated_at: now } },
  );

  await assignmentsCol.insertOne({
    id: crypto.randomUUID(),
    organization_id: p.organizationId,
    student_id: studentId,
    employee_id: employeeId,
    assigned_by_user_id: p.userId,
    is_active: true,
    assigned_at: now,
    unassigned_at: null,
    notes: notes ?? null,
    created_at: now,
    updated_at: now,
  });

  const updatedRow = await studentsCol.findOneAndUpdate(
    { id: studentId, organization_id: p.organizationId },
    {
      $set: { assigned_counselor_id: employeeId, updated_at: now },
      $inc: { version: 1 },
    },
    { returnDocument: "after", projection: { _id: 0 } },
  );

  await applicationsCol.updateMany(
    { student_id: studentId, organization_id: p.organizationId },
    { $set: { assigned_counselor_id: employeeId, updated_at: now } },
  );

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
      previous_counselor_id: existing.assigned_counselor_id,
      assigned_counselor_id: employeeId,
    },
  });

  return stripId(updatedRow as Record<string, unknown> | null);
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
  const studentsCol = await getCollection<{ id: string; extra_metadata?: Record<string, unknown> }>(
    COLLECTIONS.students,
  );
  const existing = await studentsCol.findOne(
    { id: studentId, organization_id: p.organizationId, is_archived: false },
    { projection: { _id: 0, id: 1, extra_metadata: 1 } },
  );
  if (!existing) throw new NotFoundError("Student not found");

  const setFields: Record<string, unknown> = { updated_at: new Date() };
  if (input.first_name !== undefined) setFields.first_name = input.first_name;
  if (input.last_name !== undefined) setFields.last_name = input.last_name;
  if (input.email !== undefined) setFields.email = input.email.toLowerCase();
  if (input.phone !== undefined) setFields.phone = input.phone;
  if (input.intake !== undefined) setFields.intake = input.intake;
  if (input.intake_status !== undefined) setFields.intake_status = input.intake_status;
  if (input.visa_status !== undefined) setFields.visa_status = input.visa_status;
  if (input.notes !== undefined) setFields.notes = input.notes;
  if (input.extra_metadata !== undefined) {
    setFields.extra_metadata = {
      ...(existing.extra_metadata ?? {}),
      ...input.extra_metadata,
    };
  }

  const row = await studentsCol.findOneAndUpdate(
    { id: studentId, organization_id: p.organizationId, is_archived: false },
    { $set: setFields, $inc: { version: 1 } },
    { returnDocument: "after", projection: { _id: 0 } },
  );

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

  return stripId(row as Record<string, unknown> | null);
}

export async function archiveStudent(
  p: Principal,
  studentId: string,
  meta: { requestId?: string; ipAddress?: string; userAgent?: string },
) {
  const studentsCol = await getCollection<{
    id: string;
    student_code: string;
    email?: string;
  }>(COLLECTIONS.students);
  const existing = await studentsCol.findOne(
    { id: studentId, organization_id: p.organizationId },
    { projection: { _id: 0, id: 1, student_code: 1, email: 1 } },
  );
  if (!existing) throw new NotFoundError("Student not found");

  const deleteResult = await studentsCol.deleteOne({
    id: studentId,
    organization_id: p.organizationId,
  });
  if (deleteResult.deletedCount === 0) {
    throw new NotFoundError("Student not found");
  }

  // Gather document IDs & GridFS object keys BEFORE deleting metadata so binary files are cleaned up
  const [docsCol, versionsCol, verifsCol] = await Promise.all([
    getCollection<{ id: string }>(COLLECTIONS.documents),
    getCollection<{ document_id: string; object_key?: string }>(COLLECTIONS.documentVersions),
    getCollection(COLLECTIONS.documentVerifications),
  ]);
  const studentDocs = await docsCol
    .find({ student_id: studentId, organization_id: p.organizationId }, { projection: { _id: 0, id: 1 } })
    .toArray();
  const studentDocIds = studentDocs.map((d) => d.id);
  const verRows = studentDocIds.length
    ? await versionsCol
        .find(
          {
            organization_id: p.organizationId,
            $or: [{ student_id: studentId }, { document_id: { $in: studentDocIds } }],
          },
          { projection: { _id: 0, object_key: 1 } },
        )
        .toArray()
    : [];
  const candidateKeys = [...new Set(verRows.map((v) => v.object_key).filter((k): k is string => Boolean(k)))];

  if (studentDocIds.length > 0) {
    await Promise.all([
      versionsCol.deleteMany({ organization_id: p.organizationId, document_id: { $in: studentDocIds } }),
      verifsCol.deleteMany({ organization_id: p.organizationId, document_id: { $in: studentDocIds } }),
    ]);
  }

  // Clean up associated student-scoped records while preserving immutable audit_logs
  const relatedCollections = [
    COLLECTIONS.studentAssignments,
    COLLECTIONS.studentQualifications,
    COLLECTIONS.studentTestScores,
    COLLECTIONS.studentPreferences,
    COLLECTIONS.studentDeferralEvents,
    COLLECTIONS.universityShortlists,
    COLLECTIONS.applications,
    COLLECTIONS.documentRequests,
    COLLECTIONS.documents,
    COLLECTIONS.documentVersions,
    COLLECTIONS.documentVerifications,
    COLLECTIONS.documentUploadTokens,
    COLLECTIONS.studentAccessTokens,
    COLLECTIONS.payments,
    COLLECTIONS.paymentAuditHistory,
    COLLECTIONS.invoices,
    COLLECTIONS.refunds,
    COLLECTIONS.visaApplications,
    COLLECTIONS.visaAppointments,
    COLLECTIONS.tasks,
  ] as const;

  await Promise.all(
    relatedCollections.map(async (colName) => {
      const col = await getCollection(colName);
      await col.deleteMany({ student_id: studentId, organization_id: p.organizationId });
    }),
  );

  // Remove exclusively owned binary files from MongoDB GridFS / local vault
  let deletedFilesCount = 0;
  for (const key of candidateKeys) {
    const stillReferenced = await versionsCol.countDocuments({ object_key: key });
    if (stillReferenced === 0) {
      try {
        const removed = await deleteVaultObject(key);
        if (removed) deletedFilesCount += 1;
      } catch {
        // Non-fatal: metadata already removed; log omitted to avoid exposing storage paths
      }
    }
  }

  await recordAuditEvent({
    organizationId: p.organizationId,
    actorId: p.userId,
    actorEmail: p.email,
    actorRole: [...p.roles].join(","),
    action: "student.deleted",
    resourceType: "student",
    resourceId: studentId,
    requestId: meta.requestId,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
    metadata: {
      student_code: existing.student_code,
      email: existing.email ?? null,
      permanent: true,
      deleted_files: deletedFilesCount,
    },
  });

  return {
    id: existing.id,
    student_code: existing.student_code,
    deleted: true,
    is_archived: true,
    deleted_files: deletedFilesCount,
  };
}

export async function bulkDeleteStudents(
  p: Principal,
  studentIds: string[],
  meta: { requestId?: string; ipAddress?: string; userAgent?: string },
) {
  const uniqueIds = [...new Set(studentIds.filter(Boolean))];
  if (uniqueIds.length === 0) {
    return { deleted_count: 0, deleted_ids: [] as string[] };
  }

  const studentsCol = await getCollection<{ id: string }>(COLLECTIONS.students);
  const existing = await studentsCol
    .find({ id: { $in: uniqueIds }, organization_id: p.organizationId }, { projection: { _id: 0, id: 1 } })
    .toArray();
  const targetIds = existing.map((s) => s.id);
  if (targetIds.length === 0) {
    return { deleted_count: 0, deleted_ids: [] as string[] };
  }

  await studentsCol.deleteMany({ id: { $in: targetIds }, organization_id: p.organizationId });

  // Collect document IDs & binary object keys before deleting metadata
  const [docsCol, versionsCol, verifsCol] = await Promise.all([
    getCollection<{ id: string }>(COLLECTIONS.documents),
    getCollection<{ document_id: string; object_key?: string }>(COLLECTIONS.documentVersions),
    getCollection(COLLECTIONS.documentVerifications),
  ]);
  const studentDocs = await docsCol
    .find(
      { student_id: { $in: targetIds }, organization_id: p.organizationId },
      { projection: { _id: 0, id: 1 } },
    )
    .toArray();
  const studentDocIds = studentDocs.map((d) => d.id);
  const verRows = studentDocIds.length
    ? await versionsCol
        .find(
          {
            organization_id: p.organizationId,
            $or: [{ student_id: { $in: targetIds } }, { document_id: { $in: studentDocIds } }],
          },
          { projection: { _id: 0, object_key: 1 } },
        )
        .toArray()
    : [];
  const candidateKeys = [...new Set(verRows.map((v) => v.object_key).filter((k): k is string => Boolean(k)))];

  if (studentDocIds.length > 0) {
    await Promise.all([
      versionsCol.deleteMany({ organization_id: p.organizationId, document_id: { $in: studentDocIds } }),
      verifsCol.deleteMany({ organization_id: p.organizationId, document_id: { $in: studentDocIds } }),
    ]);
  }

  const relatedCollections = [
    COLLECTIONS.studentAssignments,
    COLLECTIONS.studentQualifications,
    COLLECTIONS.studentTestScores,
    COLLECTIONS.studentPreferences,
    COLLECTIONS.studentDeferralEvents,
    COLLECTIONS.universityShortlists,
    COLLECTIONS.applications,
    COLLECTIONS.documentRequests,
    COLLECTIONS.documents,
    COLLECTIONS.documentVersions,
    COLLECTIONS.documentVerifications,
    COLLECTIONS.documentUploadTokens,
    COLLECTIONS.studentAccessTokens,
    COLLECTIONS.payments,
    COLLECTIONS.paymentAuditHistory,
    COLLECTIONS.invoices,
    COLLECTIONS.refunds,
    COLLECTIONS.visaApplications,
    COLLECTIONS.visaAppointments,
    COLLECTIONS.tasks,
  ] as const;

  await Promise.all(
    relatedCollections.map(async (colName) => {
      const col = await getCollection(colName);
      await col.deleteMany({ student_id: { $in: targetIds }, organization_id: p.organizationId });
    }),
  );

  let deletedFilesCount = 0;
  for (const key of candidateKeys) {
    const stillReferenced = await versionsCol.countDocuments({ object_key: key });
    if (stillReferenced === 0) {
      try {
        const removed = await deleteVaultObject(key);
        if (removed) deletedFilesCount += 1;
      } catch {
        // non-fatal
      }
    }
  }

  await recordAuditEvent({
    organizationId: p.organizationId,
    actorId: p.userId,
    actorEmail: p.email,
    actorRole: [...p.roles].join(","),
    action: "student.bulk_deleted",
    resourceType: "student",
    resourceId: targetIds[0]!,
    requestId: meta.requestId,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
    metadata: {
      deleted_count: targetIds.length,
      deleted_ids: targetIds,
      deleted_files: deletedFilesCount,
      permanent: true,
    },
  });

  return { deleted_count: targetIds.length, deleted_ids: targetIds, deleted_files: deletedFilesCount };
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
  const [studentsCol, deferralCol] = await Promise.all([
    getCollection<{ id: string; intake: string }>(COLLECTIONS.students),
    getCollection(COLLECTIONS.studentDeferralEvents),
  ]);

  const student = await studentsCol.findOne(
    { id: studentId, organization_id: p.organizationId, is_archived: false },
    { projection: { _id: 0, id: 1, intake: 1 } },
  );
  if (!student) throw new NotFoundError("Student not found");

  const now = new Date();
  const row = await studentsCol.findOneAndUpdate(
    { id: student.id, organization_id: p.organizationId },
    {
      $set: {
        deferred_from_intake: student.intake,
        next_preferred_intake: input.next_preferred_intake,
        intake: input.next_preferred_intake,
        intake_status: "Deferred Student",
        deferral_date: input.deferral_date,
        deferral_reason: input.deferral_reason ?? null,
        updated_at: now,
      },
      $inc: { version: 1 },
    },
    { returnDocument: "after", projection: { _id: 0 } },
  );

  await deferralCol.insertOne({
    id: crypto.randomUUID(),
    organization_id: p.organizationId,
    student_id: student.id,
    deferred_from_intake: student.intake,
    next_preferred_intake: input.next_preferred_intake,
    deferral_date: input.deferral_date,
    deferral_reason: input.deferral_reason ?? null,
    recorded_by_id: p.userId,
    created_at: now,
    updated_at: now,
  });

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
      deferred_from: student.intake,
      next_preferred_intake: input.next_preferred_intake,
    },
  });

  return stripId(row as Record<string, unknown> | null);
}
