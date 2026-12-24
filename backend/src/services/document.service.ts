import crypto from "node:crypto";
import path from "node:path";
import { DOCUMENT_CATEGORIES } from "@abroad-aspirants/shared";
import { env } from "../config/env.js";
import { COLLECTIONS, getCollection, stripId, stripIds } from "../repositories/db.js";
import type { PortalTokenContext, Principal } from "../types/auth.js";
import {
  createSignedDownloadToken,
  generateOpaqueToken,
  hashToken,
  verifySignedDownloadToken,
} from "../utils/crypto.js";
import { BadRequestError, ForbiddenError, NotFoundError } from "../utils/errors.js";
import {
  deleteVaultObject,
  readVaultObject,
  validateUploadedDocument,
  writeVaultObject,
} from "../utils/file-security.js";
import { recordAuditEvent } from "./audit.service.js";

const VALID_CATEGORIES = new Set<string>(DOCUMENT_CATEGORIES);

export async function createPortalUploadToken(
  p: Principal,
  input: {
    student_id: string;
    expires_in_hours: number;
    allowed_categories: string[];
    scopes: string[];
    max_uploads: number;
  },
  meta: { requestId?: string; ipAddress?: string; userAgent?: string },
) {
  const rawToken = generateOpaqueToken(32);
  const expiresAt = new Date(Date.now() + input.expires_in_hours * 3600 * 1000);
  const id = crypto.randomUUID();
  const now = new Date();

  const col = await getCollection(COLLECTIONS.documentUploadTokens);
  await col.insertOne({
    id,
    organization_id: p.organizationId,
    student_id: input.student_id,
    token_hash: hashToken(rawToken),
    allowed_categories: input.allowed_categories,
    scopes: input.scopes,
    max_uploads: input.max_uploads,
    uploads_count: 0,
    expires_at: expiresAt,
    revoked_at: null,
    revoked_by_id: null,
    last_used_at: null,
    created_by_id: p.userId,
    created_at: now,
    updated_at: now,
  });

  await recordAuditEvent({
    organizationId: p.organizationId,
    actorId: p.userId,
    actorEmail: p.email,
    actorRole: [...p.roles].join(","),
    action: "upload_token.created",
    resourceType: "document_upload_token",
    resourceId: id,
    requestId: meta.requestId,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
    metadata: {
      student_id: input.student_id,
      allowed_categories: input.allowed_categories,
      max_uploads: input.max_uploads,
    },
  });

  return {
    token_id: id,
    portal_token: rawToken,
    expires_at: expiresAt.toISOString(),
    allowed_categories: input.allowed_categories,
    scopes: input.scopes,
    max_uploads: input.max_uploads,
  };
}

export async function revokePortalUploadToken(
  p: Principal,
  tokenId: string,
  meta: { requestId?: string; ipAddress?: string; userAgent?: string },
) {
  const [tokensCol, studentsCol] = await Promise.all([
    getCollection<{ id: string; student_id: string }>(COLLECTIONS.documentUploadTokens),
    getCollection<{ id: string }>(COLLECTIONS.students),
  ]);

  const rec = await tokensCol.findOne(
    { id: tokenId, organization_id: p.organizationId },
    { projection: { _id: 0, id: 1, student_id: 1 } },
  );
  if (!rec) throw new NotFoundError("Upload token not found");

  if (p.isCounselorOnly) {
    const owned = await studentsCol.findOne({
      id: rec.student_id,
      organization_id: p.organizationId,
      assigned_counselor_id: p.employeeId,
    });
    if (!owned) {
      throw new ForbiddenError("Not authorized to revoke this student's upload token");
    }
  }

  const now = new Date();
  await tokensCol.updateOne(
    { id: rec.id },
    { $set: { revoked_at: now, revoked_by_id: p.userId, updated_at: now } },
  );

  await recordAuditEvent({
    organizationId: p.organizationId,
    actorId: p.userId,
    actorEmail: p.email,
    actorRole: [...p.roles].join(","),
    action: "upload_token.revoked",
    resourceType: "document_upload_token",
    resourceId: rec.id,
    requestId: meta.requestId,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  return { revoked: true };
}

export async function getPortalContext(pt: PortalTokenContext) {
  const [studentsCol, docsCol, versionsCol] = await Promise.all([
    getCollection<{ id: string; first_name: string; last_name: string; intake: string }>(
      COLLECTIONS.students,
    ),
    getCollection<{
      id: string;
      title: string;
      document_type: string;
      category: string;
      status: string;
      current_version: number;
      updated_at: Date | string;
    }>(COLLECTIONS.documents),
    getCollection<{
      document_id: string;
      version_number: number;
      file_name: string;
      mime_type: string;
      size_bytes: number;
    }>(COLLECTIONS.documentVersions),
  ]);

  const student = await studentsCol.findOne(
    { id: pt.studentId, organization_id: pt.organizationId },
    { projection: { _id: 0, id: 1, first_name: 1, last_name: 1, intake: 1 } },
  );
  if (!student) throw new NotFoundError("Student portal target not found");

  const docs = await docsCol
    .find(
      { student_id: pt.studentId, organization_id: pt.organizationId, is_archived: false },
      {
        projection: {
          _id: 0,
          id: 1,
          title: 1,
          document_type: 1,
          category: 1,
          status: 1,
          current_version: 1,
          updated_at: 1,
        },
      },
    )
    .sort({ created_at: -1 })
    .toArray();

  const versionMap = new Map<
    string,
    { file_name: string; mime_type: string; size_bytes: number }
  >();
  if (docs.length > 0) {
    const docIds = docs.map((d) => d.id);
    const versions = await versionsCol
      .find(
        { document_id: { $in: docIds }, organization_id: pt.organizationId },
        {
          projection: {
            _id: 0,
            document_id: 1,
            version_number: 1,
            file_name: 1,
            mime_type: 1,
            size_bytes: 1,
          },
        },
      )
      .toArray();
    const versionByKey = new Map<
      string,
      { file_name: string; mime_type: string; size_bytes: number }
    >();
    for (const v of versions) {
      versionByKey.set(`${v.document_id}:${v.version_number}`, {
        file_name: v.file_name,
        mime_type: v.mime_type,
        size_bytes: v.size_bytes,
      });
    }
    for (const d of docs) {
      const match = versionByKey.get(`${d.id}:${d.current_version}`);
      if (match) versionMap.set(d.id, match);
    }
  }

  return {
    student: {
      first_name: student.first_name,
      last_name: student.last_name,
      intake: student.intake,
    },
    allowed_categories: pt.allowedCategories,
    scopes: pt.scopes,
    expires_at: pt.expiresAt ?? null,
    remaining_uploads: Math.max(0, pt.maxUploads - pt.uploadsCount),
    documents: docs.map((d) => {
      const ver = versionMap.get(d.id);
      return {
        ...d,
        file_name: ver?.file_name ?? null,
        mime_type: ver?.mime_type ?? null,
        size_bytes: ver?.size_bytes ?? null,
      };
    }),
  };
}

export async function uploadDocumentViaPortal(
  pt: PortalTokenContext,
  input: {
    fileName: string;
    mimeType: string;
    buffer: Buffer;
    category: string;
    documentType: string;
    title: string;
  },
  meta: { requestId?: string; ipAddress?: string; userAgent?: string },
) {
  if (!pt.scopes.includes("documents:upload")) {
    throw new ForbiddenError("Upload token lacks upload permission");
  }
  if (!VALID_CATEGORIES.has(input.category)) {
    throw new BadRequestError("Invalid document category");
  }
  if (!pt.allowedCategories.includes(input.category)) {
    throw new ForbiddenError(`Category '${input.category}' is not permitted for this upload link`);
  }
  if (pt.uploadsCount >= pt.maxUploads) {
    throw new ForbiddenError("Upload limit reached for this portal link");
  }

  const { safeExt, normalizedMime, sha256 } = validateUploadedDocument({
    fileName: input.fileName,
    mimeType: input.mimeType,
    buffer: input.buffer,
  });

  const [tokensCol, docsCol, versionsCol] = await Promise.all([
    getCollection(COLLECTIONS.documentUploadTokens),
    getCollection<{ id: string; current_version: number }>(COLLECTIONS.documents),
    getCollection(COLLECTIONS.documentVersions),
  ]);

  const safeTitle = input.title.trim() || input.documentType.trim() || "Uploaded Document";
  const existingDoc = await docsCol.findOne(
    {
      organization_id: pt.organizationId,
      student_id: pt.studentId,
      is_archived: false,
      title: safeTitle,
    },
    { projection: { _id: 0, id: 1, current_version: 1 } },
  );

  const docId = existingDoc?.id ?? crypto.randomUUID();
  const versionNumber = existingDoc ? Number(existingDoc.current_version || 1) + 1 : 1;
  const versionId = crypto.randomUUID();
  const safeFileName = path.basename(input.fileName).replace(/[^a-zA-Z0-9._-]/g, "_");
  const randomVaultName = `${crypto.randomUUID()}${safeExt}`;
  const objectKey = `${pt.organizationId}/${pt.studentId}/${docId}/${randomVaultName}`;

  const now = new Date();
  // Atomic check-and-increment on uploads_count so concurrent uploads cannot exceed max_uploads
  const tokenUpdate = await tokensCol.findOneAndUpdate(
    {
      id: pt.id,
      revoked_at: null,
      $expr: { $lt: ["$uploads_count", "$max_uploads"] },
    },
    {
      $inc: { uploads_count: 1 },
      $set: { last_used_at: now, updated_at: now },
    },
    { returnDocument: "after" },
  );
  if (!tokenUpdate) {
    throw new ForbiddenError("Upload limit reached or token revoked");
  }

  try {
    await writeVaultObject(objectKey, input.buffer);
  } catch (err) {
    await tokensCol.updateOne({ id: pt.id }, { $inc: { uploads_count: -1 } }).catch(() => undefined);
    throw err;
  }

  const storageProvider = env.STORAGE_PROVIDER === "mongodb" ? "mongodb_gridfs" : "local";

  if (existingDoc) {
    await versionsCol.insertOne({
      id: versionId,
      organization_id: pt.organizationId,
      document_id: docId,
      version_number: versionNumber,
      object_key: objectKey,
      file_name: safeFileName,
      mime_type: normalizedMime,
      size_bytes: input.buffer.length,
      sha256_checksum: sha256,
      storage_provider: storageProvider,
      uploaded_by_id: null,
      created_at: now,
      updated_at: now,
    });
    await docsCol.updateOne(
      { id: docId, organization_id: pt.organizationId },
      {
        $set: {
          status: "Uploaded",
          current_version: versionNumber,
          scan_status: "Clean",
          quarantine_status: "Clean",
          category: input.category,
          document_type: input.documentType,
          updated_at: now,
        },
      },
    );
  } else {
    await docsCol.insertOne({
      id: docId,
      organization_id: pt.organizationId,
      student_id: pt.studentId,
      request_id: null,
      document_type: input.documentType,
      category: input.category,
      title: safeTitle,
      status: "Uploaded",
      current_version: 1,
      scan_status: "Clean",
      quarantine_status: "Clean",
      ocr_status: "Pending",
      extracted_data: {},
      is_archived: false,
      created_at: now,
      updated_at: now,
    } as { id: string; current_version: number });

    await versionsCol.insertOne({
      id: versionId,
      organization_id: pt.organizationId,
      document_id: docId,
      version_number: 1,
      object_key: objectKey,
      file_name: safeFileName,
      mime_type: normalizedMime,
      size_bytes: input.buffer.length,
      sha256_checksum: sha256,
      storage_provider: storageProvider,
      uploaded_by_id: null,
      created_at: now,
      updated_at: now,
    });
  }

  await recordAuditEvent({
    organizationId: pt.organizationId,
    actorRole: "student_portal",
    action: existingDoc ? "document.replaced_via_portal" : "document.uploaded_via_portal",
    resourceType: "document",
    resourceId: docId,
    requestId: meta.requestId,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
    metadata: {
      student_id: pt.studentId,
      category: input.category,
      version_number: versionNumber,
      sha256,
    },
  });

  return {
    document_id: docId,
    category: input.category,
    status: "Uploaded",
    sha256,
    file_name: safeFileName,
    mime_type: normalizedMime,
    size_bytes: input.buffer.length,
    current_version: versionNumber,
    updated_at: now.toISOString(),
  };
}

export async function readPortalDocumentFile(pt: PortalTokenContext, documentId: string) {
  if (!pt.scopes.includes("documents:read")) {
    throw new ForbiddenError("Upload token lacks document read permission");
  }

  const [docsCol, versionsCol] = await Promise.all([
    getCollection<{
      id: string;
      student_id: string;
      organization_id: string;
      current_version: number;
      quarantine_status: string;
    }>(COLLECTIONS.documents),
    getCollection<{
      object_key: string;
      file_name: string;
      mime_type: string;
      version_number: number;
    }>(COLLECTIONS.documentVersions),
  ]);

  const doc = await docsCol.findOne(
    {
      id: documentId,
      student_id: pt.studentId,
      organization_id: pt.organizationId,
      is_archived: false,
    },
    {
      projection: {
        _id: 0,
        id: 1,
        student_id: 1,
        organization_id: 1,
        current_version: 1,
        quarantine_status: 1,
      },
    },
  );
  if (!doc) throw new NotFoundError("Document file not found");
  if (doc.quarantine_status !== "Clean") {
    throw new ForbiddenError("Document is quarantined");
  }

  const version = await versionsCol.findOne(
    {
      document_id: doc.id,
      organization_id: pt.organizationId,
      version_number: doc.current_version,
    },
    { projection: { _id: 0, object_key: 1, file_name: 1, mime_type: 1, version_number: 1 } },
  );
  if (!version) throw new NotFoundError("Document file not found");

  const bytes = await readVaultObject(version.object_key);
  return {
    bytes,
    fileName: version.file_name,
    mimeType: version.mime_type,
  };
}

export async function listScopedDocuments(p: Principal, studentId?: string) {
  const [docsCol, studentsCol, versionsCol] = await Promise.all([
    getCollection<{
      id: string;
      organization_id: string;
      student_id: string;
      category: string;
      document_type: string;
      title: string;
      status: string;
      current_version: number;
      quarantine_status?: string;
      uploaded_by_id?: string | null;
      created_at?: Date | string;
      updated_at?: Date | string;
    }>(COLLECTIONS.documents),
    getCollection<{
      id: string;
      application_id?: string;
      first_name?: string;
      last_name?: string;
      assigned_counselor_id?: string | null;
      extra_metadata?: Record<string, unknown> | null;
    }>(COLLECTIONS.students),
    getCollection<{
      document_id: string;
      version_number: number;
      file_name?: string;
      mime_type?: string;
      size_bytes?: number;
      object_key?: string;
      created_at?: Date | string;
    }>(COLLECTIONS.documentVersions),
  ]);

  let resolvedStudentId = studentId;
  if (studentId) {
    const matchedStudent = await studentsCol.findOne(
      {
        organization_id: p.organizationId,
        $or: [{ id: studentId }, { application_id: studentId }],
      },
      { projection: { _id: 0, id: 1 } },
    );
    if (matchedStudent) resolvedStudentId = matchedStudent.id;
  }

  const filter: Record<string, unknown> = {
    organization_id: p.organizationId,
    is_archived: false,
  };
  if (resolvedStudentId) {
    filter.student_id = resolvedStudentId;
  }
  if (p.isCounselorOnly) {
    const empId = p.employeeId ?? "00000000-0000-0000-0000-000000000000";
    const assignedStudents = await studentsCol
      .find(
        {
          organization_id: p.organizationId,
          assigned_counselor_id: empId,
          is_archived: { $ne: true },
        },
        { projection: { _id: 0, id: 1 } },
      )
      .toArray();
    const studentIds = assignedStudents.map((s) => s.id);
    if (studentIds.length === 0) return [];
    if (resolvedStudentId && !studentIds.includes(resolvedStudentId)) return [];
    if (!resolvedStudentId) filter.student_id = { $in: studentIds };
  }

  const rows = await docsCol
    .find(filter, { projection: { _id: 0 } })
    .sort({ updated_at: -1, created_at: -1 })
    .toArray();

  if (rows.length === 0) return [];

  const docIds = rows.map((r) => r.id);
  const studentIds = [...new Set(rows.map((r) => r.student_id))];

  const [verRows, stuRows] = await Promise.all([
    versionsCol
      .find(
        { organization_id: p.organizationId, document_id: { $in: docIds } },
        {
          projection: {
            _id: 0,
            document_id: 1,
            version_number: 1,
            file_name: 1,
            mime_type: 1,
            size_bytes: 1,
            object_key: 1,
            created_at: 1,
          },
        },
      )
      .toArray(),
    studentsCol
      .find(
        {
          organization_id: p.organizationId,
          id: { $in: studentIds },
          is_archived: { $ne: true },
        },
        {
          projection: {
            _id: 0,
            id: 1,
            application_id: 1,
            first_name: 1,
            last_name: 1,
            extra_metadata: 1,
          },
        },
      )
      .toArray(),
  ]);

  const stuById = new Map(stuRows.map((s) => [s.id, s]));
  // Exclude documents belonging to deleted or archived students
  const visibleRows = rows.filter((r) => stuById.has(r.student_id));
  if (visibleRows.length === 0) return [];

  const verByDoc = new Map<string, typeof verRows[number]>();
  for (const v of verRows) {
    const prev = verByDoc.get(v.document_id);
    if (!prev || v.version_number > prev.version_number) {
      verByDoc.set(v.document_id, v);
    }
  }

  return visibleRows.map((r) => {
    const ver = verByDoc.get(r.id);
    const st = stuById.get(r.student_id)!;
    const meta = (st?.extra_metadata ?? {}) as Record<string, unknown>;
    const studentName = st
      ? [st.first_name, st.last_name === "-" ? "" : st.last_name]
          .filter(Boolean)
          .join(" ")
          .trim() || st.application_id || st.id
      : r.student_id;

    return {
      ...stripId(r as Record<string, unknown>),
      file_name: ver?.file_name ?? null,
      mime_type: ver?.mime_type ?? null,
      size_bytes: ver?.size_bytes ?? null,
      has_file: Boolean(ver?.object_key),
      uploaded_by: r.uploaded_by_id ? "Staff" : "Student",
      student_name: studentName,
      student_application_id: st?.application_id ?? r.student_id,
      student_country: typeof meta.country === "string" ? meta.country : null,
    };
  });
}

export async function readAuthenticatedDocumentFile(p: Principal, documentId: string) {
  const [docsCol, versionsCol] = await Promise.all([
    getCollection<{ id: string; current_version: number; quarantine_status: string }>(
      COLLECTIONS.documents,
    ),
    getCollection<{ object_key: string; file_name: string; mime_type: string; version_number: number }>(
      COLLECTIONS.documentVersions,
    ),
  ]);

  const doc = await docsCol.findOne(
    { id: documentId, organization_id: p.organizationId, is_archived: false },
    { projection: { _id: 0, id: 1, current_version: 1, quarantine_status: 1 } },
  );
  if (!doc) throw new NotFoundError("Document file not found");
  if (doc.quarantine_status && doc.quarantine_status !== "Clean") {
    throw new ForbiddenError("Document is quarantined");
  }

  const version = await versionsCol.findOne(
    { document_id: doc.id, organization_id: p.organizationId, version_number: doc.current_version },
    { projection: { _id: 0, object_key: 1, file_name: 1, mime_type: 1 } },
  );
  if (!version) throw new NotFoundError("Document file not found");

  const bytes = await readVaultObject(version.object_key);
  return {
    bytes,
    fileName: version.file_name,
    mimeType: version.mime_type,
  };
}

export async function listDocumentVersions(p: Principal, documentId: string) {
  const [docsCol, versionsCol] = await Promise.all([
    getCollection<{ id: string }>(COLLECTIONS.documents),
    getCollection<{
      id: string;
      document_id: string;
      version_number: number;
      file_name: string;
      mime_type: string;
      size_bytes: number;
      uploaded_by_id?: string | null;
      created_at: Date | string;
    }>(COLLECTIONS.documentVersions),
  ]);

  const doc = await docsCol.findOne(
    { id: documentId, organization_id: p.organizationId, is_archived: false },
    { projection: { _id: 0, id: 1 } },
  );
  if (!doc) throw new NotFoundError("Document not found");

  const rows = await versionsCol
    .find(
      { document_id: doc.id, organization_id: p.organizationId },
      {
        projection: {
          _id: 0,
          id: 1,
          document_id: 1,
          version_number: 1,
          file_name: 1,
          mime_type: 1,
          size_bytes: 1,
          uploaded_by_id: 1,
          created_at: 1,
        },
      },
    )
    .sort({ version_number: -1 })
    .toArray();
  return stripIds(rows);
}

export async function issueSignedDownloadUrl(p: Principal, documentId: string) {
  const docsCol = await getCollection<{ id: string }>(COLLECTIONS.documents);
  const doc = await docsCol.findOne(
    { id: documentId, organization_id: p.organizationId, is_archived: false },
    { projection: { _id: 0, id: 1 } },
  );
  if (!doc) throw new NotFoundError("Document not found");

  const signed = await createSignedDownloadToken({
    documentId: doc.id,
    organizationId: p.organizationId,
    userId: p.userId,
    ttlSeconds: 120,
  });

  return {
    download_url: `/api/v1/documents/download?token=${encodeURIComponent(signed.token)}`,
    expires_at: signed.expiresAt,
  };
}

export async function downloadDocumentBySignedToken(rawToken: string) {
  let claims: Awaited<ReturnType<typeof verifySignedDownloadToken>>;
  try {
    claims = await verifySignedDownloadToken(rawToken);
  } catch {
    throw new ForbiddenError("Invalid or expired download URL");
  }

  const [docsCol, versionsCol] = await Promise.all([
    getCollection<{ id: string; current_version: number; quarantine_status: string }>(
      COLLECTIONS.documents,
    ),
    getCollection<{ object_key: string; file_name: string; mime_type: string }>(
      COLLECTIONS.documentVersions,
    ),
  ]);

  const doc = await docsCol.findOne(
    { id: claims.documentId, organization_id: claims.organizationId, is_archived: false },
    { projection: { _id: 0, id: 1, current_version: 1, quarantine_status: 1 } },
  );
  if (!doc) throw new NotFoundError("Document file not found");
  if (doc.quarantine_status !== "Clean") {
    throw new ForbiddenError("Document is quarantined");
  }

  const version = await versionsCol.findOne(
    { document_id: doc.id, version_number: doc.current_version },
    { projection: { _id: 0, object_key: 1, file_name: 1, mime_type: 1 } },
  );
  if (!version) throw new NotFoundError("Document file not found");

  const bytes = await readVaultObject(version.object_key);
  return {
    bytes,
    fileName: version.file_name,
    mimeType: version.mime_type,
  };
}

export async function verifyOrRejectDocument(
  p: Principal,
  documentId: string,
  input: { decision: "Verified" | "Rejected" | "Resubmission"; notes?: string },
  meta: { requestId?: string; ipAddress?: string; userAgent?: string },
) {
  const [docsCol, verifCol] = await Promise.all([
    getCollection<{ id: string; status: string }>(COLLECTIONS.documents),
    getCollection(COLLECTIONS.documentVerifications),
  ]);

  const now = new Date();
  const updated = await docsCol.findOneAndUpdate(
    { id: documentId, organization_id: p.organizationId, is_archived: false },
    { $set: { status: input.decision, updated_at: now } },
    { returnDocument: "after", projection: { _id: 0, id: 1, status: 1 } },
  );
  if (!updated) throw new NotFoundError("Document not found");

  await verifCol.insertOne({
    id: crypto.randomUUID(),
    organization_id: p.organizationId,
    document_id: updated.id,
    verifier_id: p.userId,
    decision: input.decision,
    notes: input.notes ?? null,
    created_at: now,
    updated_at: now,
  });

  await recordAuditEvent({
    organizationId: p.organizationId,
    actorId: p.userId,
    actorEmail: p.email,
    actorRole: [...p.roles].join(","),
    action: input.decision === "Verified" ? "document.verified" : "document.rejected",
    resourceType: "document",
    resourceId: updated.id,
    requestId: meta.requestId,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
    changedFields: { status: input.decision },
  });

  return stripId(updated as Record<string, unknown>);
}

/**
 * Permanently delete a document, its version/verification history, and any
 * exclusively referenced binary object in MongoDB GridFS / local vault.
 */
export async function deleteDocumentWithFile(
  p: Principal,
  documentId: string,
  meta: { requestId?: string; ipAddress?: string; userAgent?: string },
) {
  const [docsCol, versionsCol, verifsCol] = await Promise.all([
    getCollection<{ id: string; student_id: string; title?: string }>(COLLECTIONS.documents),
    getCollection<{ document_id: string; object_key?: string }>(COLLECTIONS.documentVersions),
    getCollection(COLLECTIONS.documentVerifications),
  ]);

  const doc = await docsCol.findOne(
    { id: documentId, organization_id: p.organizationId },
    { projection: { _id: 0, id: 1, student_id: 1, title: 1 } },
  );
  if (!doc) throw new NotFoundError("Document not found");

  const verRows = await versionsCol
    .find(
      { document_id: doc.id, organization_id: p.organizationId },
      { projection: { _id: 0, object_key: 1 } },
    )
    .toArray();
  const candidateKeys = [
    ...new Set(verRows.map((v) => v.object_key).filter((k): k is string => Boolean(k))),
  ];

  await Promise.all([
    verifsCol.deleteMany({ document_id: doc.id, organization_id: p.organizationId }),
    versionsCol.deleteMany({ document_id: doc.id, organization_id: p.organizationId }),
    docsCol.deleteOne({ id: doc.id, organization_id: p.organizationId }),
  ]);

  let deletedFiles = 0;
  for (const key of candidateKeys) {
    const stillReferenced = await versionsCol.countDocuments({ object_key: key });
    if (stillReferenced === 0) {
      try {
        const removed = await deleteVaultObject(key);
        if (removed) deletedFiles += 1;
      } catch {
        // non-fatal after DB delete; avoids leaking internal paths
      }
    }
  }

  await recordAuditEvent({
    organizationId: p.organizationId,
    actorId: p.userId,
    actorEmail: p.email,
    actorRole: [...p.roles].join(","),
    action: "document.deleted",
    resourceType: "document",
    resourceId: doc.id,
    requestId: meta.requestId,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
    metadata: {
      student_id: doc.student_id,
      deleted_files: deletedFiles,
      deleted_versions: verRows.length,
    },
  });

  return { id: doc.id, deleted: true, deleted_files: deletedFiles };
}
