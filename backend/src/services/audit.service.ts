import crypto from "node:crypto";
import type { Request } from "express";
import { COLLECTIONS, getCollection } from "../repositories/db.js";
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

export async function recordAuditEvent(input: AuditInput): Promise<void> {
  try {
    const col = await getCollection(COLLECTIONS.auditLogs);
    const now = new Date();
    await col.insertOne({
      id: crypto.randomUUID(),
      organization_id: input.organizationId,
      actor_id: input.actorId ?? null,
      actor_email: input.actorEmail ?? null,
      actor_role: input.actorRole ?? null,
      action: input.action,
      resource_type: input.resourceType,
      resource_id: input.resourceId ?? null,
      changed_fields: redactRecord(input.changedFields),
      request_id: input.requestId ?? null,
      ip_address: input.ipAddress ?? null,
      user_agent: input.userAgent ? input.userAgent.slice(0, 255) : null,
      metadata_json: redactRecord(input.metadata),
      created_at: now,
      updated_at: now,
    });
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
