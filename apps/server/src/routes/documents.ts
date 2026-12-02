import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import express, { Router } from "express";
import { z } from "zod";
import { recordAuditEvent } from "../audit.ts";
import { config } from "../config.ts";
import { query, queryOne } from "../db/client.ts";
import { requireAuth, requirePortalToken } from "../middleware/auth.ts";
import { generateOpaqueToken, hashToken } from "../security.ts";

export const documentsRouter = Router();

const ALLOWED_MIMES = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
]);
const MAX_BYTES = 15 * 1024 * 1024;

function saveVaultBytes(objectKey: string, buf: Buffer): string {
  const root = path.resolve(config.storageDir);
  const target = path.resolve(root, objectKey);
  if (!target.startsWith(root)) {
    throw new Error("Invalid object key");
  }
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, buf);
  return crypto.createHash("sha256").update(buf).digest("hex");
}

documentsRouter.post("/portal-tokens", requireAuth, async (req, res) => {
  const p = req.principal!;
  const parsed = z
    .object({
      student_id: z.string().uuid(),
      expires_in_hours: z.number().int().min(1).max(720).default(72),
      scopes: z.array(z.string()).default(["documents:read", "documents:upload"]),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.flatten() });
    return;
  }

  const rawToken = generateOpaqueToken(32);
  const expiresAt = new Date(Date.now() + parsed.data.expires_in_hours * 3600 * 1000);
  const id = crypto.randomUUID();
  await query(
    `INSERT INTO student_access_tokens (id, organization_id, student_id, token_hash, scopes, expires_at, created_by_id)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7)`,
    [
      id,
      p.organizationId,
      parsed.data.student_id,
      hashToken(rawToken),
      JSON.stringify(parsed.data.scopes),
      expiresAt.toISOString(),
      p.userId,
    ],
  );
  res.status(201).json({
    token_id: id,
    portal_token: rawToken,
    expires_at: expiresAt.toISOString(),
    scopes: parsed.data.scopes,
  });
});

documentsRouter.post("/portal-tokens/:tokenId/revoke", requireAuth, async (req, res) => {
  const p = req.principal!;
  const updated = await queryOne(
    `UPDATE student_access_tokens SET revoked_at = NOW()
     WHERE id = $1 AND organization_id = $2 RETURNING id`,
    [req.params.tokenId, p.organizationId],
  );
  if (!updated) {
    res.status(404).json({ detail: "Token not found" });
    return;
  }
  res.json({ revoked: true });
});

documentsRouter.get("/portal/:token", requirePortalToken, async (req, res) => {
  const pt = req.portalToken!;
  const student = await queryOne(
    `SELECT id, first_name, last_name, intake FROM students WHERE id = $1`,
    [pt.student_id],
  );
  const docs = await query(
    `SELECT id, title, document_type, status FROM documents WHERE student_id = $1`,
    [pt.student_id],
  );
  res.json({ student, scopes: pt.scopes, documents: docs });
});

documentsRouter.post(
  "/portal/:token/upload",
  requirePortalToken,
  express.raw({ type: "*/*", limit: MAX_BYTES }),
  async (req, res) => {
    const pt = req.portalToken!;
    if (!pt.scopes.includes("documents:upload")) {
      res.status(403).json({ detail: "Token lacks upload scope" });
      return;
    }
    const mimeType = String(req.headers["content-type"] || "application/pdf").split(";")[0].trim();
    if (!ALLOWED_MIMES.has(mimeType)) {
      res.status(400).json({ detail: "Unsupported MIME type" });
      return;
    }
    const body = Buffer.isBuffer(req.body) ? req.body : Buffer.from(req.body || "");
    if (body.length === 0 || body.length > MAX_BYTES) {
      res.status(400).json({ detail: "Invalid file size" });
      return;
    }

    const docId = crypto.randomUUID();
    const docType = String(req.query.document_type || "Passport");
    const title = String(req.query.title || "Uploaded Document");
    const fileName = String(req.query.file_name || "document.pdf").replace(/[^a-zA-Z0-9._-]/g, "_");
    const objectKey = `${pt.organization_id}/${pt.student_id}/${docId}/v1_${fileName}`;
    const sha256 = saveVaultBytes(objectKey, body);

    await query(
      `INSERT INTO documents (id, organization_id, student_id, document_type, title, status, current_version)
       VALUES ($1, $2, $3, $4, $5, 'Uploaded', 1)`,
      [docId, pt.organization_id, pt.student_id, docType, title],
    );
    await query(
      `INSERT INTO document_versions (id, organization_id, document_id, version_number, object_key, file_name, mime_type, size_bytes, sha256_checksum)
       VALUES ($1, $2, $3, 1, $4, $5, $6, $7, $8)`,
      [crypto.randomUUID(), pt.organization_id, docId, objectKey, fileName, mimeType, body.length, sha256],
    );
    res.json({ document_id: docId, status: "Uploaded", sha256 });
  },
);

documentsRouter.post("/:documentId/verify", requireAuth, async (req, res) => {
  const p = req.principal!;
  const parsed = z
    .object({
      decision: z.enum(["Verified", "Rejected", "Resubmission"]),
      notes: z.string().optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.flatten() });
    return;
  }
  const doc = await queryOne(
    `UPDATE documents SET status = $1, updated_at = NOW()
     WHERE id = $2 AND organization_id = $3 RETURNING id, status`,
    [parsed.data.decision, req.params.documentId, p.organizationId],
  );
  if (!doc) {
    res.status(404).json({ detail: "Document not found" });
    return;
  }
  await query(
    `INSERT INTO document_verifications (id, organization_id, document_id, verifier_id, decision, notes)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [crypto.randomUUID(), p.organizationId, doc.id, p.userId, parsed.data.decision, parsed.data.notes ?? null],
  );
  await recordAuditEvent({
    organizationId: p.organizationId,
    actorId: p.userId,
    actorEmail: p.email,
    action: "document.verified",
    resourceType: "document",
    resourceId: String(doc.id),
    metadata: { decision: parsed.data.decision },
  });
  res.json(doc);
});
