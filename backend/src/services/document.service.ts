import crypto from "node:crypto";
import path from "node:path";
import { DOCUMENT_CATEGORIES } from "@abroad-aspirants/shared";
import { query, queryOne, withTransaction } from "../repositories/db.js";
import type { PortalTokenContext, Principal } from "../types/auth.js";
import {
  createSignedDownloadToken,
  generateOpaqueToken,
  hashToken,
  verifySignedDownloadToken,
} from "../utils/crypto.js";
import { BadRequestError, ForbiddenError, NotFoundError } from "../utils/errors.js";
import { readVaultFile, validateUploadedDocument, writeVaultFile } from "../utils/file-security.js";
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

  await query(
    `INSERT INTO document_upload_tokens (
       id, organization_id, student_id, token_hash, allowed_categories,
       scopes, max_uploads, expires_at, created_by_id
     )
     VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7, $8, $9)`,
    [
      id,
      p.organizationId,
      input.student_id,
      hashToken(rawToken),
      JSON.stringify(input.allowed_categories),
      JSON.stringify(input.scopes),
      input.max_uploads,
      expiresAt.toISOString(),
      p.userId,
    ],
  );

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
  const rec = await queryOne<{ id: string; student_id: string }>(
    `SELECT id, student_id FROM document_upload_tokens WHERE id = $1 AND organization_id = $2`,
    [tokenId, p.organizationId],
  );
  if (!rec) throw new NotFoundError("Upload token not found");

  if (p.isCounselorOnly) {
    const owned = await queryOne<{ id: string }>(
      `SELECT id FROM students WHERE id = $1 AND organization_id = $2 AND assigned_counselor_id = $3`,
      [rec.student_id, p.organizationId, p.employeeId],
    );
    if (!owned) {
      throw new ForbiddenError("Not authorized to revoke this student's upload token");
    }
  }

  await query(
    `UPDATE document_upload_tokens SET revoked_at = NOW(), revoked_by_id = $1, updated_at = NOW() WHERE id = $2`,
    [p.userId, rec.id],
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
  const student = await queryOne<{
    id: string;
    first_name: string;
    last_name: string;
    intake: string;
  }>(
    `SELECT id, first_name, last_name, intake FROM students WHERE id = $1 AND organization_id = $2`,
    [pt.studentId, pt.organizationId],
  );
  if (!student) throw new NotFoundError("Student portal target not found");

  const docs = await query(
    `SELECT id, title, document_type, category, status, current_version, updated_at
     FROM documents
     WHERE student_id = $1 AND organization_id = $2 AND is_archived = FALSE
     ORDER BY created_at DESC`,
    [pt.studentId, pt.organizationId],
  );

  return {
    student: {
      first_name: student.first_name,
      intake: student.intake,
    },
    allowed_categories: pt.allowedCategories,
    scopes: pt.scopes,
    remaining_uploads: Math.max(0, pt.maxUploads - pt.uploadsCount),
    documents: docs,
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

  const docId = crypto.randomUUID();
  const versionId = crypto.randomUUID();
  const randomVaultName = `${crypto.randomUUID()}${safeExt}`;
  const objectKey = `${pt.organizationId}/${pt.studentId}/${docId}/${randomVaultName}`;

  writeVaultFile(objectKey, input.buffer);

  await withTransaction(async (tx) => {
    const tokenUpdate = await tx.queryOne<{ id: string }>(
      `UPDATE document_upload_tokens
       SET uploads_count = uploads_count + 1, last_used_at = NOW(), updated_at = NOW()
       WHERE id = $1 AND uploads_count < max_uploads AND revoked_at IS NULL
       RETURNING id`,
      [pt.id],
    );
    if (!tokenUpdate) {
      throw new ForbiddenError("Upload limit reached or token revoked");
    }

    await tx.query(
      `INSERT INTO documents (
         id, organization_id, student_id, document_type, category,
         title, status, current_version, scan_status, quarantine_status
       )
       VALUES ($1, $2, $3, $4, $5, $6, 'Uploaded', 1, 'Clean', 'Clean')`,
      [docId, pt.organizationId, pt.studentId, input.documentType, input.category, input.title],
    );

    await tx.query(
      `INSERT INTO document_versions (
         id, organization_id, document_id, version_number, object_key,
         file_name, mime_type, size_bytes, sha256_checksum, storage_provider
       )
       VALUES ($1, $2, $3, 1, $4, $5, $6, $7, $8, 'local')`,
      [
        versionId,
        pt.organizationId,
        docId,
        objectKey,
        path.basename(input.fileName).replace(/[^a-zA-Z0-9._-]/g, "_"),
        normalizedMime,
        input.buffer.length,
        sha256,
      ],
    );
  });

  await recordAuditEvent({
    organizationId: pt.organizationId,
    actorRole: "student_portal",
    action: "document.uploaded_via_portal",
    resourceType: "document",
    resourceId: docId,
    requestId: meta.requestId,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
    metadata: {
      student_id: pt.studentId,
      category: input.category,
      sha256,
    },
  });

  return {
    document_id: docId,
    category: input.category,
    status: "Uploaded",
    sha256,
  };
}

export async function listScopedDocuments(p: Principal, studentId?: string) {
  return withTransaction(async (tx) => {
    const params: unknown[] = [p.organizationId];
    let where = `d.organization_id = $1 AND d.is_archived = FALSE`;
    if (studentId) {
      params.push(studentId);
      where += ` AND d.student_id = $${params.length}`;
    }
    if (p.isCounselorOnly) {
      params.push(p.employeeId ?? "00000000-0000-0000-0000-000000000000");
      where += ` AND s.assigned_counselor_id = $${params.length}`;
    }
    return tx.query(
      `SELECT d.*
       FROM documents d
       JOIN students s ON s.id = d.student_id
       WHERE ${where}
       ORDER BY d.created_at DESC`,
      params,
    );
  }, p);
}

export async function issueSignedDownloadUrl(p: Principal, documentId: string) {
  const doc = await queryOne<{ id: string }>(
    `SELECT id FROM documents WHERE id = $1 AND organization_id = $2 AND is_archived = FALSE`,
    [documentId, p.organizationId],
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

  const version = await queryOne<{
    object_key: string;
    file_name: string;
    mime_type: string;
    quarantine_status: string;
  }>(
    `SELECT dv.object_key, dv.file_name, dv.mime_type, d.quarantine_status
     FROM documents d
     JOIN document_versions dv ON dv.document_id = d.id AND dv.version_number = d.current_version
     WHERE d.id = $1 AND d.organization_id = $2 AND d.is_archived = FALSE`,
    [claims.documentId, claims.organizationId],
  );
  if (!version) throw new NotFoundError("Document file not found");
  if (version.quarantine_status !== "Clean") {
    throw new ForbiddenError("Document is quarantined");
  }

  const bytes = readVaultFile(version.object_key);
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
  const doc = await withTransaction(async (tx) => {
    const updated = await tx.queryOne<{ id: string; status: string }>(
      `UPDATE documents SET status = $1, updated_at = NOW()
       WHERE id = $2 AND organization_id = $3 AND is_archived = FALSE
       RETURNING id, status`,
      [input.decision, documentId, p.organizationId],
    );
    if (!updated) throw new NotFoundError("Document not found");

    await tx.query(
      `INSERT INTO document_verifications (id, organization_id, document_id, verifier_id, decision, notes)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        crypto.randomUUID(),
        p.organizationId,
        updated.id,
        p.userId,
        input.decision,
        input.notes ?? null,
      ],
    );

    return updated;
  }, p);

  await recordAuditEvent({
    organizationId: p.organizationId,
    actorId: p.userId,
    actorEmail: p.email,
    actorRole: [...p.roles].join(","),
    action: input.decision === "Verified" ? "document.verified" : "document.rejected",
    resourceType: "document",
    resourceId: doc.id,
    requestId: meta.requestId,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
    changedFields: { status: input.decision },
  });

  return doc;
}
