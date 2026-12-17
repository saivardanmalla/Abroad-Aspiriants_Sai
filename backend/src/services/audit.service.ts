import crypto from "node:crypto";
import type { Request } from "express";
import { query, type TxClient } from "../repositories/db.js";
import { logger } from "../utils/logger.js";

const SENSITIVE_KEYS = new Set([
  "password",
  "password_hash",
  "current_password",
  "new_password",
  "token",
  "access_token",
  "refresh_token",
  "csrf_token",
  "secret",
  "mfa_secret",
  "passport_number",
  "gmailpassword",
  "apspassword",
  "uniassistpassword",
  "card_number",
  "cvv",
  "bank_account",
  "razorpay_signature",
]);

export function redactRecord(obj?: Record<string, unknown> | null): Record<string, unknown> {
  if (!obj) return {};
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (SENSITIVE_KEYS.has(k.toLowerCase())) {
      out[k] = "[REDACTED]";
    } else if (v && typeof v === "object" && !Array.isArray(v)) {
      out[k] = redactRecord(v as Record<string, unknown>);
    } else {
      out[k] = v;
    }
  }
  return out;
}

export interface AuditInput {
  organizationId: string;
  actorId?: string | null;
  actorEmail?: string | null;
  actorRole?: string | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  changedFields?: Record<string, unknown>;
  requestId?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  metadata?: Record<string, unknown>;
}

export async function recordAuditEvent(input: AuditInput, tx?: TxClient): Promise<void> {
  const execQuery = tx ? tx.query.bind(tx) : query;
  try {
    await execQuery(
      `INSERT INTO audit_logs (
         id, organization_id, actor_id, actor_email, actor_role,
         action, resource_type, resource_id, changed_fields,
         request_id, ip_address, user_agent, metadata_json
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11, $12, $13::jsonb)`,
      [
        crypto.randomUUID(),
        input.organizationId,
        input.actorId ?? null,
        input.actorEmail ?? null,
        input.actorRole ?? null,
        input.action,
        input.resourceType,
        input.resourceId ?? null,
        JSON.stringify(redactRecord(input.changedFields)),
        input.requestId ?? null,
        input.ipAddress ?? null,
        input.userAgent ? input.userAgent.slice(0, 255) : null,
        JSON.stringify(redactRecord(input.metadata)),
      ],
    );
  } catch (err) {
    logger.error({ err, action: input.action }, "Failed to persist audit event");
  }
}

export function auditContextFromReq(req: Request) {
  const p = req.principal;
  return {
    organizationId: p?.organizationId ?? "",
    actorId: p?.userId ?? null,
    actorEmail: p?.email ?? null,
    actorRole: p ? [...p.roles].sort().join(",") || "user" : "anonymous",
    requestId: req.requestId ?? null,
    ipAddress: req.ip ?? null,
    userAgent: typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"] : null,
  };
}
