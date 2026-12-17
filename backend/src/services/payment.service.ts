import crypto from "node:crypto";
import { env } from "../config/env.js";
import { withTransaction } from "../repositories/db.js";
import type { Principal } from "../types/auth.js";
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from "../utils/errors.js";
import { recordAuditEvent } from "./audit.service.js";

function toCents(amount: number | string): number {
  const n = typeof amount === "number" ? amount : Number(amount);
  if (!Number.isFinite(n) || n <= 0) {
    throw new BadRequestError("Monetary amount must be greater than zero");
  }
  return Math.round(n * 100);
}

function formatCents(cents: number): string {
  return (cents / 100).toFixed(2);
}

export async function listScopedPayments(p: Principal) {
  return withTransaction(async (tx) => {
    const params: unknown[] = [p.organizationId];
    let where = `pay.organization_id = $1`;
    if (p.isCounselorOnly) {
      params.push(p.employeeId ?? "00000000-0000-0000-0000-000000000000");
      where += ` AND s.assigned_counselor_id = $${params.length}`;
    }
    const rows = await tx.query<{
      id: string;
      student_id: string;
      category: string;
      amount: string;
      paid_amount: string;
      currency: string;
      status: string;
      created_at: string;
    }>(
      `SELECT pay.*
       FROM payments pay
       JOIN students s ON s.id = pay.student_id
       WHERE ${where}
       ORDER BY pay.created_at DESC`,
      params,
    );
    return rows.map((r) => {
      const totalCents = Math.round(Number(r.amount) * 100);
      const paidCents = Math.round(Number(r.paid_amount) * 100);
      return {
        ...r,
        remaining_balance: formatCents(Math.max(0, totalCents - paidCents)),
      };
    });
  }, p);
}

export async function createPaymentRecord(
  p: Principal,
  input: {
    student_id: string;
    category: string;
    amount: number;
    currency: string;
    notes?: string;
  },
  idempotencyKey: string | undefined,
  meta: { requestId?: string; ipAddress?: string; userAgent?: string },
) {
  const amountCents = toCents(input.amount);
  const amountStr = formatCents(amountCents);
  const reqHash = crypto.createHash("sha256").update(JSON.stringify(input)).digest("hex");

  const result = await withTransaction(async (tx) => {
    if (idempotencyKey) {
      const existing = await tx.queryOne<{
        request_hash: string;
        response_status: number;
        response_body: Record<string, unknown>;
      }>(
        `SELECT request_hash, response_status, response_body
         FROM idempotency_keys
         WHERE organization_id = $1 AND scope = 'payment.create' AND idempotency_key = $2`,
        [p.organizationId, idempotencyKey],
      );
      if (existing) {
        if (existing.request_hash !== reqHash) {
          throw new ConflictError("Idempotency key reused with different payload");
        }
        return { replayed: true, status: existing.response_status, body: existing.response_body };
      }
    }

    const student = await tx.queryOne<{ id: string }>(
      `SELECT id FROM students WHERE id = $1 AND organization_id = $2 AND is_archived = FALSE`,
      [input.student_id, p.organizationId],
    );
    if (!student) throw new NotFoundError("Student not found");

    const id = crypto.randomUUID();
    const orderId = `order_${crypto.randomUUID().replace(/-/g, "").slice(0, 14)}`;
    const row = await tx.queryOne<Record<string, unknown>>(
      `INSERT INTO payments (id, organization_id, student_id, category, amount, paid_amount, currency, status, razorpay_order_id, notes)
       VALUES ($1, $2, $3, $4, $5::numeric, 0, $6, 'Pending', $7, $8)
       RETURNING *`,
      [
        id,
        p.organizationId,
        input.student_id,
        input.category,
        amountStr,
        input.currency,
        orderId,
        input.notes ?? null,
      ],
    );
    if (!row) throw new BadRequestError("Failed to create payment");

    await tx.query(
      `INSERT INTO payment_audit_history (
         id, organization_id, payment_id, student_id, actor_id, event_type,
         amount_delta, previous_paid_amount, new_paid_amount, previous_status, new_status, notes
       )
       VALUES ($1, $2, $3, $4, $5, 'payment_created', $6::numeric, 0, 0, NULL, 'Pending', $7)`,
      [
        crypto.randomUUID(),
        p.organizationId,
        id,
        input.student_id,
        p.userId,
        amountStr,
        input.notes ?? null,
      ],
    );

    const body: Record<string, unknown> = { ...row, remaining_balance: amountStr };

    if (idempotencyKey) {
      await tx.query(
        `INSERT INTO idempotency_keys (id, organization_id, actor_id, scope, idempotency_key, request_hash, response_status, response_body)
         VALUES ($1, $2, $3, 'payment.create', $4, $5, 201, $6::jsonb)`,
        [
          crypto.randomUUID(),
          p.organizationId,
          p.userId,
          idempotencyKey,
          reqHash,
          JSON.stringify(body),
        ],
      );
    }

    return { replayed: false, status: 201, body };
  }, p);

  if (!result.replayed) {
    await recordAuditEvent({
      organizationId: p.organizationId,
      actorId: p.userId,
      actorEmail: p.email,
      actorRole: [...p.roles].join(","),
      action: "payment.created",
      resourceType: "payment",
      resourceId: String(result.body.id),
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      changedFields: { amount: amountStr, currency: input.currency },
    });
  }

  return result;
}

export async function recordPartialPayment(
  p: Principal,
  paymentId: string,
  input: { amount_paid: number; reference_number?: string; notes?: string },
  idempotencyKey: string | undefined,
  meta: { requestId?: string; ipAddress?: string; userAgent?: string },
) {
  const deltaCents = toCents(input.amount_paid);
  const reqHash = crypto
    .createHash("sha256")
    .update(JSON.stringify({ paymentId, ...input }))
    .digest("hex");

  const result = await withTransaction(async (tx) => {
    if (idempotencyKey) {
      const existing = await tx.queryOne<{
        request_hash: string;
        response_status: number;
        response_body: Record<string, unknown>;
      }>(
        `SELECT request_hash, response_status, response_body
         FROM idempotency_keys
         WHERE organization_id = $1 AND scope = 'payment.installment' AND idempotency_key = $2`,
        [p.organizationId, idempotencyKey],
      );
      if (existing) {
        if (existing.request_hash !== reqHash) {
          throw new ConflictError("Idempotency key reused with different payload");
        }
        return { replayed: true, body: existing.response_body };
      }
    }

    const pay = await tx.queryOne<{
      id: string;
      student_id: string;
      amount: string;
      paid_amount: string;
      status: string;
    }>(
      `SELECT id, student_id, amount, paid_amount, status
       FROM payments
       WHERE id = $1 AND organization_id = $2
       FOR UPDATE`,
      [paymentId, p.organizationId],
    );
    if (!pay) throw new NotFoundError("Payment not found");
    if (pay.status === "Refunded") {
      throw new BadRequestError("Cannot collect installment against a refunded payment");
    }

    const totalCents = Math.round(Number(pay.amount) * 100);
    const prevPaidCents = Math.round(Number(pay.paid_amount) * 100);
    const nextPaidCents = prevPaidCents + deltaCents;

    if (nextPaidCents > totalCents) {
      throw new BadRequestError("Payment exceeds remaining balance");
    }

    const nextStatus = nextPaidCents === totalCents ? "Paid" : "Partially Paid";
    const paidAtIso = nextStatus === "Paid" ? new Date().toISOString() : null;
    const updated = await tx.queryOne<Record<string, unknown>>(
      `UPDATE payments
       SET paid_amount = $1::numeric,
           status = $2,
           paid_at = COALESCE($3::timestamptz, paid_at),
           updated_at = NOW()
       WHERE id = $4
       RETURNING *`,
      [formatCents(nextPaidCents), nextStatus, paidAtIso, pay.id],
    );

    await tx.query(
      `INSERT INTO payment_audit_history (
         id, organization_id, payment_id, student_id, actor_id, event_type,
         amount_delta, previous_paid_amount, new_paid_amount, previous_status,
         new_status, reference_number, notes
       )
       VALUES ($1, $2, $3, $4, $5, 'installment_recorded', $6::numeric, $7::numeric, $8::numeric, $9, $10, $11, $12)`,
      [
        crypto.randomUUID(),
        p.organizationId,
        pay.id,
        pay.student_id,
        p.userId,
        formatCents(deltaCents),
        formatCents(prevPaidCents),
        formatCents(nextPaidCents),
        pay.status,
        nextStatus,
        input.reference_number ?? null,
        input.notes ?? null,
      ],
    );

    const body = {
      ...updated,
      remaining_balance: formatCents(totalCents - nextPaidCents),
    };

    if (idempotencyKey) {
      await tx.query(
        `INSERT INTO idempotency_keys (id, organization_id, actor_id, scope, idempotency_key, request_hash, response_status, response_body)
         VALUES ($1, $2, $3, 'payment.installment', $4, $5, 200, $6::jsonb)`,
        [
          crypto.randomUUID(),
          p.organizationId,
          p.userId,
          idempotencyKey,
          reqHash,
          JSON.stringify(body),
        ],
      );
    }

    return {
      replayed: false,
      body,
      prevPaid: formatCents(prevPaidCents),
      nextPaid: formatCents(nextPaidCents),
    };
  }, p);

  if (!result.replayed) {
    await recordAuditEvent({
      organizationId: p.organizationId,
      actorId: p.userId,
      actorEmail: p.email,
      actorRole: [...p.roles].join(","),
      action: "payment.installment_recorded",
      resourceType: "payment",
      resourceId: paymentId,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      changedFields: {
        previous_paid_amount: result.prevPaid,
        new_paid_amount: result.nextPaid,
      },
    });
  }

  return result.body;
}

export async function recordPaymentRefund(
  p: Principal,
  paymentId: string,
  input: { amount: number; reason: string },
  meta: { requestId?: string; ipAddress?: string; userAgent?: string },
) {
  const refundCents = toCents(input.amount);
  const out = await withTransaction(async (tx) => {
    const pay = await tx.queryOne<{
      id: string;
      student_id: string;
      amount: string;
      paid_amount: string;
      status: string;
    }>(
      `SELECT id, student_id, amount, paid_amount, status FROM payments WHERE id = $1 AND organization_id = $2 FOR UPDATE`,
      [paymentId, p.organizationId],
    );
    if (!pay) throw new NotFoundError("Payment not found");

    const paidCents = Math.round(Number(pay.paid_amount) * 100);
    if (refundCents > paidCents) {
      throw new BadRequestError("Refund amount exceeds collected amount");
    }

    const nextPaidCents = paidCents - refundCents;
    const nextStatus = nextPaidCents === 0 ? "Refunded" : "Partially Paid";

    await tx.query(
      `INSERT INTO refunds (id, organization_id, payment_id, amount, reason, status)
       VALUES ($1, $2, $3, $4::numeric, $5, 'Processed')`,
      [crypto.randomUUID(), p.organizationId, pay.id, formatCents(refundCents), input.reason],
    );

    const updated = await tx.queryOne<Record<string, unknown>>(
      `UPDATE payments SET paid_amount = $1::numeric, status = $2, updated_at = NOW() WHERE id = $3 RETURNING *`,
      [formatCents(nextPaidCents), nextStatus, pay.id],
    );

    await tx.query(
      `INSERT INTO payment_audit_history (
         id, organization_id, payment_id, student_id, actor_id, event_type,
         amount_delta, previous_paid_amount, new_paid_amount, previous_status, new_status, notes
       )
       VALUES ($1, $2, $3, $4, $5, 'refund_recorded', $6::numeric, $7::numeric, $8::numeric, $9, $10, $11)`,
      [
        crypto.randomUUID(),
        p.organizationId,
        pay.id,
        pay.student_id,
        p.userId,
        `-${formatCents(refundCents)}`,
        formatCents(paidCents),
        formatCents(nextPaidCents),
        pay.status,
        nextStatus,
        input.reason,
      ],
    );

    return updated;
  }, p);

  await recordAuditEvent({
    organizationId: p.organizationId,
    actorId: p.userId,
    actorEmail: p.email,
    actorRole: [...p.roles].join(","),
    action: "payment.refund_recorded",
    resourceType: "payment",
    resourceId: paymentId,
    requestId: meta.requestId,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
    changedFields: { refund_amount: formatCents(refundCents) },
  });

  return out;
}

export async function handleRazorpayWebhook(rawBuf: Buffer, signatureHeader: string | undefined) {
  if (!env.RAZORPAY_WEBHOOK_SECRET) {
    throw new ForbiddenError("Razorpay webhook secret is not configured");
  }
  if (!signatureHeader) {
    throw new BadRequestError("Missing Razorpay signature");
  }
  const expected = crypto
    .createHmac("sha256", env.RAZORPAY_WEBHOOK_SECRET)
    .update(rawBuf)
    .digest("hex");
  const a = Buffer.from(signatureHeader, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    throw new BadRequestError("Invalid Razorpay signature");
  }

  const payload = JSON.parse(rawBuf.toString("utf8"));
  const entity = payload?.payload?.payment?.entity ?? {};
  const eventId = String(payload.event_id || entity.id || crypto.randomUUID());

  return withTransaction(async (tx) => {
    const existing = await tx.queryOne(
      `SELECT id FROM payment_webhook_events WHERE event_id = $1`,
      [eventId],
    );
    if (existing) return { status: "duplicate_ignored" };

    await tx.query(
      `INSERT INTO payment_webhook_events (id, provider, event_id, event_type, payload, processed_at)
       VALUES ($1, 'razorpay', $2, $3, $4::jsonb, NOW())`,
      [
        crypto.randomUUID(),
        eventId,
        String(payload.event || "payment.captured"),
        JSON.stringify(payload),
      ],
    );

    if (entity.order_id) {
      const payment = await tx.queryOne<{
        id: string;
        organization_id: string;
        student_id: string;
        amount: string;
        currency: string;
        status: string;
      }>(`SELECT * FROM payments WHERE razorpay_order_id = $1 FOR UPDATE`, [entity.order_id]);

      if (payment && payment.status !== "Paid") {
        await tx.query(
          `UPDATE payments
           SET status = 'Paid', paid_amount = amount, razorpay_payment_id = $1, paid_at = NOW(), updated_at = NOW()
           WHERE id = $2`,
          [entity.id ?? null, payment.id],
        );
        await tx.query(
          `INSERT INTO invoices (id, organization_id, payment_id, student_id, invoice_number, subtotal, tax_amount, total_amount, currency, issued_at)
           VALUES ($1, $2, $3, $4, $5, $6::numeric, 0, $6::numeric, $7, NOW())`,
          [
            crypto.randomUUID(),
            payment.organization_id,
            payment.id,
            payment.student_id,
            `INV-${payment.id.slice(0, 8).toUpperCase()}`,
            payment.amount,
            payment.currency,
          ],
        );
      }
    }

    return { status: "processed" };
  });
}
