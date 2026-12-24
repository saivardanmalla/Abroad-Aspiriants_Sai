import express, { Router, type Router as ExpressRouter } from "express";
import { env } from "../config/env.js";
import {
  authenticate,
  authorizeDocumentAccess,
  authorizePermission,
  authorizeRole,
  authorizeStudentAccess,
  validateUploadToken,
} from "../middleware/auth.middleware.js";
import { portalLimiter } from "../middleware/rate-limit.middleware.js";
import { validateBody } from "../middleware/validate.middleware.js";
import {
  createPortalUploadToken,
  deleteDocumentWithFile,
  downloadDocumentBySignedToken,
  getPortalContext,
  issueSignedDownloadUrl,
  listDocumentVersions,
  listScopedDocuments,
  readAuthenticatedDocumentFile,
  readPortalDocumentFile,
  revokePortalUploadToken,
  uploadDocumentViaPortal,
  verifyOrRejectDocument,
} from "../services/document.service.js";
import { z } from "zod";
import { sendPortalEmail } from "../services/email.service.js";
import { BadRequestError } from "../utils/errors.js";
import { createPortalTokenSchema, verifyDocumentSchema } from "../validators/crm.validators.js";

export const documentsRouter: ExpressRouter = Router();
export const documentPortalRouter: ExpressRouter = Router();

documentPortalRouter.get(
  "/:token",
  portalLimiter,
  validateUploadToken(),
  async (req, res, next) => {
    try {
      const ctx = await getPortalContext(req.portalToken!);
      res.json(ctx);
    } catch (err) {
      next(err);
    }
  },
);

documentPortalRouter.post(
  "/:token/upload",
  portalLimiter,
  validateUploadToken(),
  express.raw({ type: "*/*", limit: env.MAX_UPLOAD_SIZE }),
  async (req, res, next) => {
    try {
      const buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.from(req.body || "");
      const mimeType = String(req.headers["content-type"] || "application/pdf");
      const fileName = String(req.query.file_name || "document.pdf");
      const category = String(req.query.category || "Other");
      const documentType = String(req.query.document_type || "Passport");
      const title = String(req.query.title || "Uploaded Document");

      const result = await uploadDocumentViaPortal(
        req.portalToken!,
        { fileName, mimeType, buffer, category, documentType, title },
        reqMeta(req),
      );
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  },
);

documentPortalRouter.get(
  "/:token/files/:docId",
  portalLimiter,
  validateUploadToken(),
  async (req, res, next) => {
    try {
      const docId = Array.isArray(req.params.docId) ? req.params.docId[0] : req.params.docId;
      if (!docId) throw new BadRequestError("Missing document ID");
      const file = await readPortalDocumentFile(req.portalToken!, String(docId));
      const isDownload = String(req.query.download || "") === "1";
      res.setHeader("Content-Type", file.mimeType);
      res.setHeader("Content-Length", String(file.bytes.length));
      res.setHeader(
        "Content-Disposition",
        `${isDownload ? "attachment" : "inline"}; filename="${file.fileName.replace(/"/g, "")}"`,
      );
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Cache-Control", "private, no-store");
      res.send(file.bytes);
    } catch (err) {
      next(err);
    }
  },
);

function reqMeta(req: { requestId?: string; ip?: string; headers: Record<string, unknown> }) {
  return {
    requestId: req.requestId,
    ipAddress: req.ip,
    userAgent:
      typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"] : undefined,
  };
}

documentsRouter.get(
  "/",
  authenticate(),
  authorizePermission("documents.read"),
  async (req, res, next) => {
    try {
      const studentId = typeof req.query.student_id === "string" ? req.query.student_id : undefined;
      const rows = await listScopedDocuments(req.principal!, studentId);
      res.json(rows);
    } catch (err) {
      next(err);
    }
  },
);

documentsRouter.post(
  "/portal-tokens",
  authenticate(),
  authorizePermission("upload_tokens.manage"),
  validateBody(createPortalTokenSchema),
  authorizeStudentAccess("student_id", "body"),
  async (req, res, next) => {
    try {
      const created = await createPortalUploadToken(req.principal!, req.body, reqMeta(req));
      res.status(201).json(created);
    } catch (err) {
      next(err);
    }
  },
);

documentsRouter.post(
  "/portal-tokens/:tokenId/revoke",
  authenticate(),
  authorizePermission("upload_tokens.manage"),
  async (req, res, next) => {
    try {
      const out = await revokePortalUploadToken(
        req.principal!,
        String(req.params.tokenId),
        reqMeta(req),
      );
      res.json(out);
    } catch (err) {
      next(err);
    }
  },
);

const sendPortalEmailSchema = z.object({
  to: z.string().email(),
  subject: z.string().min(1).max(200),
  message: z.string().min(1).max(5000),
  portal_url: z.string().url(),
  student_id: z.string().optional(),
});

documentsRouter.post(
  "/portal-tokens/send-email",
  authenticate(),
  authorizePermission("upload_tokens.manage"),
  validateBody(sendPortalEmailSchema),
  async (req, res, next) => {
    try {
      const p = req.principal!;
      const out = await sendPortalEmail({
        to: req.body.to,
        subject: req.body.subject,
        message: req.body.message,
        portalUrl: req.body.portal_url,
        organizationId: p.organizationId,
        actorId: p.userId,
        actorEmail: p.email,
        actorRole: [...p.roles].join(","),
        studentId: req.body.student_id,
        ...reqMeta(req),
      });
      res.json({ sent: true, ...out });
    } catch (err) {
      next(err);
    }
  },
);

documentsRouter.get("/download", async (req, res, next) => {
  try {
    const rawToken = typeof req.query.token === "string" ? req.query.token : "";
    if (!rawToken) throw new BadRequestError("Missing download token");
    const file = await downloadDocumentBySignedToken(rawToken);
    res.setHeader("Content-Type", file.mimeType);
    res.setHeader("Content-Length", String(file.bytes.length));
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${file.fileName.replace(/"/g, "")}"`,
    );
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.send(file.bytes);
  } catch (err) {
    next(err);
  }
});

documentsRouter.get(
  "/:documentId/file",
  authenticate(),
  authorizePermission("documents.read"),
  authorizeDocumentAccess("documentId"),
  async (req, res, next) => {
    try {
      const file = await readAuthenticatedDocumentFile(req.principal!, String(req.params.documentId));
      const isDownload = String(req.query.download || "") === "1";
      res.setHeader("Content-Type", file.mimeType);
      res.setHeader("Content-Length", String(file.bytes.length));
      res.setHeader(
        "Content-Disposition",
        `${isDownload ? "attachment" : "inline"}; filename="${file.fileName.replace(/"/g, "")}"`,
      );
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Cache-Control", "private, no-store");
      res.send(file.bytes);
    } catch (err) {
      next(err);
    }
  },
);

documentsRouter.get(
  "/:documentId/versions",
  authenticate(),
  authorizePermission("documents.read"),
  authorizeDocumentAccess("documentId"),
  async (req, res, next) => {
    try {
      const versions = await listDocumentVersions(req.principal!, String(req.params.documentId));
      res.json(versions);
    } catch (err) {
      next(err);
    }
  },
);

documentsRouter.get(
  "/:documentId/download-url",
  authenticate(),
  authorizePermission("documents.read"),
  authorizeDocumentAccess("documentId"),
  async (req, res, next) => {
    try {
      const signed = await issueSignedDownloadUrl(req.principal!, String(req.params.documentId));
      res.json(signed);
    } catch (err) {
      next(err);
    }
  },
);

documentsRouter.post(
  "/:documentId/verify",
  authenticate(),
  authorizePermission("documents.verify"),
  authorizeDocumentAccess("documentId"),
  validateBody(verifyDocumentSchema),
  async (req, res, next) => {
    try {
      const doc = await verifyOrRejectDocument(
        req.principal!,
        String(req.params.documentId),
        req.body,
        reqMeta(req),
      );
      res.json(doc);
    } catch (err) {
      next(err);
    }
  },
);

documentsRouter.delete(
  "/:documentId",
  authenticate(),
  authorizeRole("admin", "super_admin"),
  authorizeDocumentAccess("documentId"),
  async (req, res, next) => {
    try {
      const result = await deleteDocumentWithFile(
        req.principal!,
        String(req.params.documentId),
        reqMeta(req),
      );
      res.json(result);
    } catch (err) {
      next(err);
    }
  },
);
