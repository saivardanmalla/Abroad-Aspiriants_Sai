import crypto from "node:crypto";
import { env } from "../config/env.js";
import { COLLECTIONS, getCollection, stripId } from "../repositories/db.js";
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

interface PaymentDoc {
  id: string;
  organization_id: string;
  student_id: string;
  category: string;
  amount: string;
  paid_amount: string;
  currency: string;
  status: string;
  razorpay_order_id: string | null;
  razorpay_payment_id: string | null;
  paid_at: Date | string | null;
  notes: string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

export async function listScopedPayments(p: Principal) {
  const [paymentsCol, studentsCol] = await Promise.all([
    getCollection<PaymentDoc>(COLLECTIONS.payments),
    getCollection<{ id: string }>(COLLECTIONS.students),
  ]);

  const filter: Record<string, unknown> = { organization_id: p.organizationId };
  if (p.isCounselorOnly) {
    const empId = p.employeeId ?? "00000000-0000-0000-0000-000000000000";
    const assignedStudents = await studentsCol
      .find(
        { organization_id: p.organizationId, assigned_counselor_id: empId },
        { projection: { _id: 0, id: 1 } },
      )
      .toArray();
    const studentIds = assignedStudents.map((s) => s.id);
    if (studentIds.length === 0) return [];
    filter.student_id = { $in: studentIds };
  }

  const rows = await paymentsCol
    .find(filter, { projection: { _id: 0 } })
    .sort({ created_at: -1 })
    .toArray();

  return rows.map((r) => {
    const totalCents = Math.round(Number(r.amount) * 100);
    const paidCents = Math.round(Number(r.paid_amount) * 100);
    return {
      ...stripId(r as unknown as Record<string, unknown>),
      remaining_balance: formatCents(Math.max(0, totalCents - paidCents)),
    };
  });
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

  const [idemCol, studentsCol, paymentsCol, auditCol] = await Promise.all([
    getCollection<{
      request_hash: string;
      response_status: number;
      response_body: Record<string, unknown>;
    }>(COLLECTIONS.idempotencyKeys),
    getCollection(COLLECTIONS.students),
    getCollection<PaymentDoc>(COLLECTIONS.payments),
    getCollection(COLLECTIONS.paymentAuditHistory),
  ]);

  if (idempotencyKey) {
    const existing = await idemCol.findOne(
      {
        organization_id: p.organizationId,
        scope: "payment.create",
        idempotency_key: idempotencyKey,
      },
      { projection: { _id: 0 } },
    );
    if (existing) {
      if (existing.request_hash !== reqHash) {
        throw new ConflictError("Idempotency key reused with different payload");
      }
      return { replayed: true, status: existing.response_status, body: existing.response_body };
    }
  }

  const student = await studentsCol.findOne({
    id: input.student_id,
    organization_id: p.organizationId,
    is_archived: false,
  });
  if (!student) throw new NotFoundError("Student not found");

  const id = crypto.randomUUID();
  const orderId = `order_${crypto.randomUUID().replace(/-/g, "").slice(0, 14)}`;
  const now = new Date();
  const payDoc: PaymentDoc = {
    id,
    organization_id: p.organizationId,
    student_id: input.student_id,
    category: input.category,
    amount: amountStr,
    paid_amount: "0.00",
    currency: input.currency,
    status: "Pending",
    razorpay_order_id: orderId,
    razorpay_payment_id: null,
    paid_at: null,
    notes: input.notes ?? null,
    created_at: now,
    updated_at: now,
  };

  await paymentsCol.insertOne({ ...payDoc });

  await auditCol.insertOne({
    id: crypto.randomUUID(),
    organization_id: p.organizationId,
    payment_id: id,
    student_id: input.student_id,
    actor_id: p.userId,
    event_type: "payment_created",
    amount_delta: amountStr,
    previous_paid_amount: "0.00",
    new_paid_amount: "0.00",
    previous_status: null,
    new_status: "Pending",
    notes: input.notes ?? null,
    created_at: now,
  });

  const body: Record<string, unknown> = { ...payDoc, remaining_balance: amountStr };

  if (idempotencyKey) {
    await idemCol.insertOne({
      id: crypto.randomUUID(),
      organization_id: p.organizationId,
      actor_id: p.userId,
      scope: "payment.create",
      idempotency_key: idempotencyKey,
      request_hash: reqHash,
      response_status: 201,
      response_body: body,
      created_at: now,
    } as never);
  }

  await recordAuditEvent({
    organizationId: p.organizationId,
    actorId: p.userId,
    actorEmail: p.email,
    actorRole: [...p.roles].join(","),
    action: "payment.created",
    resourceType: "payment",
    resourceId: id,
    requestId: meta.requestId,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
    changedFields: { amount: amountStr, currency: input.currency },
  });

  return { replayed: false, status: 201, body };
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

  const [idemCol, paymentsCol, auditCol] = await Promise.all([
    getCollection<{
      request_hash: string;
      response_status: number;
      response_body: Record<string, unknown>;
    }>(COLLECTIONS.idempotencyKeys),
    getCollection<PaymentDoc>(COLLECTIONS.payments),
    getCollection(COLLECTIONS.paymentAuditHistory),
  ]);

  if (idempotencyKey) {
    const existing = await idemCol.findOne(
      {
        organization_id: p.organizationId,
        scope: "payment.installment",
        idempotency_key: idempotencyKey,
      },
      { projection: { _id: 0 } },
    );
    if (existing) {
      if (existing.request_hash !== reqHash) {
        throw new ConflictError("Idempotency key reused with different payload");
      }
      return existing.response_body;
    }
  }

  const pay = await paymentsCol.findOne(
    { id: paymentId, organization_id: p.organizationId },
    { projection: { _id: 0 } },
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
  const now = new Date();
  const updated = await paymentsCol.findOneAndUpdate(
    {
      id: pay.id,
      organization_id: p.organizationId,
      paid_amount: pay.paid_amount,
    },
    {
      $set: {
        paid_amount: formatCents(nextPaidCents),
        status: nextStatus,
        paid_at: nextStatus === "Paid" ? now : pay.paid_at,
        updated_at: now,
      },
    },
    { returnDocument: "after", projection: { _id: 0 } },
  );
  if (!updated) {
    throw new ConflictError("Payment was modified concurrently; please retry");
  }

  await auditCol.insertOne({
    id: crypto.randomUUID(),
    organization_id: p.organizationId,
    payment_id: pay.id,
    student_id: pay.student_id,
    actor_id: p.userId,
    event_type: "installment_recorded",
    amount_delta: formatCents(deltaCents),
    previous_paid_amount: formatCents(prevPaidCents),
    new_paid_amount: formatCents(nextPaidCents),
    previous_status: pay.status,
    new_status: nextStatus,
    reference_number: input.reference_number ?? null,
    notes: input.notes ?? null,
    created_at: now,
  });

  const body = {
    ...stripId(updated as unknown as Record<string, unknown>),
    remaining_balance: formatCents(totalCents - nextPaidCents),
  };

  if (idempotencyKey) {
    await idemCol.insertOne({
      id: crypto.randomUUID(),
      organization_id: p.organizationId,
      actor_id: p.userId,
      scope: "payment.installment",
      idempotency_key: idempotencyKey,
      request_hash: reqHash,
      response_status: 200,
      response_body: body,
      created_at: now,
    } as never);
  }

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
      previous_paid_amount: formatCents(prevPaidCents),
      new_paid_amount: formatCents(nextPaidCents),
    },
  });

  return body;
}

export async function recordPaymentRefund(
  p: Principal,
  paymentId: string,
  input: { amount: number; reason: string },
  meta: { requestId?: string; ipAddress?: string; userAgent?: string },
) {
  const refundCents = toCents(input.amount);
  const [paymentsCol, refundsCol, auditCol] = await Promise.all([
    getCollection<PaymentDoc>(COLLECTIONS.payments),
    getCollection(COLLECTIONS.refunds),
    getCollection(COLLECTIONS.paymentAuditHistory),
  ]);

  const pay = await paymentsCol.findOne(
    { id: paymentId, organization_id: p.organizationId },
    { projection: { _id: 0 } },
  );
  if (!pay) throw new NotFoundError("Payment not found");

  const paidCents = Math.round(Number(pay.paid_amount) * 100);
  if (refundCents > paidCents) {
    throw new BadRequestError("Refund amount exceeds collected amount");
  }

  const nextPaidCents = paidCents - refundCents;
  const nextStatus = nextPaidCents === 0 ? "Refunded" : "Partially Paid";
  const now = new Date();

  await refundsCol.insertOne({
    id: crypto.randomUUID(),
    organization_id: p.organizationId,
    payment_id: pay.id,
    amount: formatCents(refundCents),
    reason: input.reason,
    status: "Processed",
    created_at: now,
    updated_at: now,
  });

  const updated = await paymentsCol.findOneAndUpdate(
    { id: pay.id, organization_id: p.organizationId },
    {
      $set: {
        paid_amount: formatCents(nextPaidCents),
        status: nextStatus,
        updated_at: now,
      },
    },
    { returnDocument: "after", projection: { _id: 0 } },
  );

  await auditCol.insertOne({
    id: crypto.randomUUID(),
    organization_id: p.organizationId,
    payment_id: pay.id,
    student_id: pay.student_id,
    actor_id: p.userId,
    event_type: "refund_recorded",
    amount_delta: `-${formatCents(refundCents)}`,
    previous_paid_amount: formatCents(paidCents),
    new_paid_amount: formatCents(nextPaidCents),
    previous_status: pay.status,
    new_status: nextStatus,
    notes: input.reason,
    created_at: now,
  });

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

  return stripId(updated as unknown as Record<string, unknown> | null);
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

  const [webhooksCol, paymentsCol, invoicesCol] = await Promise.all([
    getCollection(COLLECTIONS.paymentWebhookEvents),
    getCollection<PaymentDoc>(COLLECTIONS.payments),
    getCollection(COLLECTIONS.invoices),
  ]);

  const existing = await webhooksCol.findOne({ event_id: eventId });
  if (existing) return { status: "duplicate_ignored" };

  const now = new Date();
  await webhooksCol.insertOne({
    id: crypto.randomUUID(),
    provider: "razorpay",
    event_id: eventId,
    event_type: String(payload.event || "payment.captured"),
    payload,
    processed_at: now,
    created_at: now,
    updated_at: now,
  });

  if (entity.order_id) {
    const payment = await paymentsCol.findOne(
      { razorpay_order_id: entity.order_id },
      { projection: { _id: 0 } },
    );

    if (payment && payment.status !== "Paid") {
      await paymentsCol.updateOne(
        { id: payment.id },
        {
          $set: {
            status: "Paid",
            paid_amount: payment.amount,
            razorpay_payment_id: entity.id ?? null,
            paid_at: now,
            updated_at: now,
          },
        },
      );
      await invoicesCol.insertOne({
        id: crypto.randomUUID(),
        organization_id: payment.organization_id,
        payment_id: payment.id,
        student_id: payment.student_id,
        invoice_number: `INV-${payment.id.slice(0, 8).toUpperCase()}`,
        subtotal: payment.amount,
        tax_amount: "0.00",
        total_amount: payment.amount,
        currency: payment.currency,
        issued_at: now,
        created_at: now,
        updated_at: now,
      });
    }
  }

  return { status: "processed" };
}
