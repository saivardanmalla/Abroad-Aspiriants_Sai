import { recordAuditEvent } from "./audit.service.js";
import { AppError } from "../utils/errors.js";

export async function sendPortalEmail(input: {
  to: string;
  subject: string;
  message: string;
  portalUrl: string;
  organizationId: string;
  actorId: string;
  actorEmail: string;
  actorRole: string;
  studentId?: string;
  requestId?: string;
  ipAddress?: string;
  userAgent?: string;
}): Promise<{ id: string; provider: "resend" }> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = process.env.EMAIL_FROM?.trim() || "Abroad Aspirants <onboarding@resend.dev>";

  if (!apiKey) {
    throw new AppError(
      503,
      "Email provider not configured: set RESEND_API_KEY (and optional EMAIL_FROM) on the backend.",
      "SERVICE_UNAVAILABLE",
    );
  }

  const textBody = `${input.message.trim()}\n\nUpload Portal Link: ${input.portalUrl}`;
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from,
      to: [input.to],
      subject: input.subject,
      text: textBody,
    }),
  });

  if (!res.ok) {
    const errBody = await res.text().catch(() => "");
    await recordAuditEvent({
      organizationId: input.organizationId,
      actorId: input.actorId,
      actorEmail: input.actorEmail,
      actorRole: input.actorRole,
      action: "email.failed",
      resourceType: "student",
      resourceId: input.studentId ?? input.to,
      requestId: input.requestId,
      ipAddress: input.ipAddress,
      userAgent: input.userAgent,
      metadata: { to: input.to, status: res.status },
    });
    throw new AppError(502, `Email delivery failed (${res.status}): ${errBody || res.statusText}`, "EMAIL_DELIVERY_FAILED");
  }

  const data = (await res.json()) as { id?: string };
  await recordAuditEvent({
    organizationId: input.organizationId,
    actorId: input.actorId,
    actorEmail: input.actorEmail,
    actorRole: input.actorRole,
    action: "email.sent",
    resourceType: "student",
    resourceId: input.studentId ?? input.to,
    requestId: input.requestId,
    ipAddress: input.ipAddress,
    userAgent: input.userAgent,
    metadata: { to: input.to, provider: "resend", message_id: data.id ?? null },
  });

  return { id: data.id ?? "sent", provider: "resend" };
}
