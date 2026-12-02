import crypto from "node:crypto";
import { query } from "./db/client.ts";

const SENSITIVE_KEYS = new Set([
  "password",
  "password_hash",
  "token",
  "refresh_token",
  "secret",
  "mfa_secret",
]);

function sanitize(data?: Record<string, unknown>): Record<string, unknown> {
  if (!data) return {};
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(data)) {
    out[k] = SENSITIVE_KEYS.has(k.toLowerCase()) ? "[REDACTED]" : v;
  }
  return out;
}

export async function recordAuditEvent(input: {
  organizationId: string;
  actorId?: string | null;
  actorEmail?: string | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  ipAddress?: string | null;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  await query(
    `INSERT INTO audit_logs (id, organization_id, actor_id, actor_email, action, resource_type, resource_id, ip_address, metadata_json)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)`,
    [
      crypto.randomUUID(),
      input.organizationId,
      input.actorId ?? null,
      input.actorEmail ?? null,
      input.action,
      input.resourceType,
      input.resourceId ?? null,
      input.ipAddress ?? null,
      JSON.stringify(sanitize(input.metadata)),
    ],
  );
}
