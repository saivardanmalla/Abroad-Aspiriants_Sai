import express, { Router, type Router as ExpressRouter } from "express";
import {
  authenticate,
  authorizePaymentAccess,
  authorizePermission,
  authorizeRole,
  authorizeStudentAccess,
} from "../middleware/auth.middleware.js";
import { validateBody } from "../middleware/validate.middleware.js";
import {
  createPaymentRecord,
  deletePaymentTransaction,
  getOrganizationPaymentDashboard,
  handleRazorpayWebhook,
  listScopedPayments,
  recordPartialPayment,
  recordPaymentRefund,
  recordStudentPaymentForPortal,
} from "../services/payment.service.js";
import {
  createPaymentSchema,
  createRefundSchema,
  recordPaymentInstallmentSchema,
  recordStudentPaymentSchema,
} from "../validators/crm.validators.js";

export const paymentsRouter: ExpressRouter = Router();
export const razorpayWebhookRouter: ExpressRouter = Router();

razorpayWebhookRouter.post(
  "/razorpay",
  express.raw({ type: "application/json", limit: "2mb" }),
  async (req, res, next) => {
    try {
      if (!Buffer.isBuffer(req.body)) {
        res.status(400).json({ detail: "Raw JSON request buffer required", code: "BAD_REQUEST" });
        return;
      }
      const sig =
        typeof req.headers["x-razorpay-signature"] === "string"
          ? req.headers["x-razorpay-signature"]
          : undefined;
      const out = await handleRazorpayWebhook(req.body, sig);
      res.json(out);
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

paymentsRouter.get(
  "/dashboard",
  authenticate(),
  authorizePermission("payments.read"),
  async (req, res, next) => {
    try {
      const dashboard = await getOrganizationPaymentDashboard(req.principal!);
      res.json(dashboard);
    } catch (err) {
      next(err);
    }
  },
);

paymentsRouter.post(
  "/record",
  authenticate(),
  authorizePermission("students.update"),
  validateBody(recordStudentPaymentSchema),
  async (req, res, next) => {
    try {
      const idempotencyKey =
        typeof req.headers["idempotency-key"] === "string"
          ? req.headers["idempotency-key"].trim()
          : undefined;
      const result = await recordStudentPaymentForPortal(
        req.principal!,
        req.body,
        idempotencyKey,
        reqMeta(req),
      );
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  },
);

paymentsRouter.get(
  "/",
  authenticate(),
  authorizePermission("payments.read"),
  async (req, res, next) => {
    try {
      const rows = await listScopedPayments(req.principal!);
      res.json(rows);
    } catch (err) {
      next(err);
    }
  },
);

paymentsRouter.post(
  "/",
  authenticate(),
  authorizePermission("payments.create"),
  validateBody(createPaymentSchema),
  authorizeStudentAccess("student_id", "body"),
  async (req, res, next) => {
    try {
      const idempotencyKey =
        typeof req.headers["idempotency-key"] === "string"
          ? req.headers["idempotency-key"].trim()
          : undefined;
      const result = await createPaymentRecord(
        req.principal!,
        req.body,
        idempotencyKey,
        reqMeta(req),
      );
      res.status(result.status).json(result.body);
    } catch (err) {
      next(err);
    }
  },
);

paymentsRouter.post(
  "/:id/installments",
  authenticate(),
  authorizePermission("payments.update"),
  authorizePaymentAccess("id"),
  validateBody(recordPaymentInstallmentSchema),
  async (req, res, next) => {
    try {
      const idempotencyKey =
        typeof req.headers["idempotency-key"] === "string"
          ? req.headers["idempotency-key"].trim()
          : undefined;
      const updated = await recordPartialPayment(
        req.principal!,
        String(req.params.id),
        req.body,
        idempotencyKey,
        reqMeta(req),
      );
      res.json(updated);
    } catch (err) {
      next(err);
    }
  },
);

paymentsRouter.post(
  "/:id/refund",
  authenticate(),
  authorizeRole("admin", "super_admin"),
  authorizePermission("payments.update"),
  authorizePaymentAccess("id"),
  validateBody(createRefundSchema),
  async (req, res, next) => {
    try {
      const updated = await recordPaymentRefund(
        req.principal!,
        String(req.params.id),
        req.body,
        reqMeta(req),
      );
      res.json(updated);
    } catch (err) {
      next(err);
    }
  },
);

paymentsRouter.delete(
  "/transactions/:txnId",
  authenticate(),
  authorizeRole("admin", "super_admin"),
  authorizePermission("payments.update"),
  async (req, res, next) => {
    try {
      const result = await deletePaymentTransaction(
        req.principal!,
        String(req.params.txnId),
        reqMeta(req),
      );
      res.json(result);
    } catch (err) {
      next(err);
    }
  },
);
