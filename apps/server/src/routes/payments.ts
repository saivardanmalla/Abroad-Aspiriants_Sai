import crypto from "node:crypto";
import express, { Router } from "express";
import { z } from "zod";
import { recordAuditEvent } from "../audit.ts";
import { config } from "../config.ts";
import { query, queryOne } from "../db/client.ts";
import { requireAuth } from "../middleware/auth.ts";

export const paymentsRouter = Router();

paymentsRouter.get("/", requireAuth, async (req, res) => {
  const p = req.principal!;
  const rows = await query(
    `SELECT * FROM payments WHERE organization_id = $1 ORDER BY created_at DESC`,
    [p.organizationId],
  );
  res.json(rows);
});

paymentsRouter.post("/", requireAuth, async (req, res) => {
  const p = req.principal!;
  const parsed = z
    .object({
      student_id: z.string().uuid(),
      category: z.string().default("Consultancy Fee"),
      amount: z.union([z.number().positive(), z.string()]),
      currency: z.string().default("INR"),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.flatten() });
    return;
  }

  const student = await queryOne(
    `SELECT id FROM students WHERE id = $1 AND organization_id = $2`,
    [parsed.data.student_id, p.organizationId],
  );
  if (!student) {
    res.status(404).json({ detail: "Student not found" });
    return;
  }

  const id = crypto.randomUUID();
  const orderId = `order_${crypto.randomUUID().replace(/-/g, "").slice(0, 14)}`;
  const row = await queryOne(
    `INSERT INTO payments (id, organization_id, student_id, category, amount, currency, razorpay_order_id)
     VALUES ($1, $2, $3, $4, $5::numeric, $6, $7) RETURNING *`,
    [id, p.organizationId, parsed.data.student_id, parsed.data.category, String(parsed.data.amount), parsed.data.currency, orderId],
  );
  await recordAuditEvent({
    organizationId: p.organizationId,
    actorId: p.userId,
    actorEmail: p.email,
    action: "payment.created",
    resourceType: "payment",
    resourceId: id,
  });
  res.status(201).json(row);
});

paymentsRouter.post(
  "/webhooks/razorpay",
  express.raw({ type: "application/json" }),
  async (req, res) => {
    const rawBuf = Buffer.isBuffer(req.body)
      ? req.body
      : Buffer.from(JSON.stringify(req.body || {}));

    if (config.razorpayWebhookSecret) {
      const sig = req.headers["x-razorpay-signature"];
      if (typeof sig !== "string") {
        res.status(400).json({ detail: "Missing Razorpay signature" });
        return;
      }
      const expected = crypto
        .createHmac("sha256", config.razorpayWebhookSecret)
        .update(rawBuf)
        .digest("hex");
      const a = Buffer.from(sig, "utf8");
      const b = Buffer.from(expected, "utf8");
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        res.status(400).json({ detail: "Invalid Razorpay signature" });
        return;
      }
    }

    const payload = JSON.parse(rawBuf.toString("utf8"));
    const entity = payload?.payload?.payment?.entity ?? {};
    const eventId = String(payload.event_id || entity.id || crypto.randomUUID());

    const existing = await queryOne(
      `SELECT id FROM payment_webhook_events WHERE event_id = $1`,
      [eventId],
    );
    if (existing) {
      res.json({ status: "duplicate_ignored" });
      return;
    }

    await query(
      `INSERT INTO payment_webhook_events (id, provider, event_id, event_type, payload, processed_at)
       VALUES ($1, 'razorpay', $2, $3, $4::jsonb, NOW())`,
      [crypto.randomUUID(), eventId, String(payload.event || "payment.captured"), JSON.stringify(payload)],
    );

    if (entity.order_id) {
      const payment = await queryOne<{
        id: string;
        organization_id: string;
        student_id: string;
        amount: string;
        currency: string;
        status: string;
      }>(`SELECT * FROM payments WHERE razorpay_order_id = $1`, [entity.order_id]);

      if (payment && payment.status !== "Paid") {
        await query(
          `UPDATE payments SET status = 'Paid', paid_amount = amount, razorpay_payment_id = $1, paid_at = NOW(), updated_at = NOW()
           WHERE id = $2`,
          [entity.id ?? null, payment.id],
        );
        await query(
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
    res.json({ status: "processed" });
  },
);
