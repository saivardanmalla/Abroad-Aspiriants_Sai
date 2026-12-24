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
  discount?: string;
  paid_amount: string;
  currency: string;
  status: string;
  razorpay_order_id: string | null;
  razorpay_payment_id: string | null;
  recorded_by_id?: string | null;
  recorded_by_name?: string | null;
  paid_at: Date | string | null;
  notes: string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

function toCentsAllowZero(amount: number | string | undefined | null): number {
  if (amount === undefined || amount === null || amount === "") return 0;
  const n = typeof amount === "number" ? amount : Number(amount);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.round(n * 100);
}

/**
 * Organization-wide payment listing for Admins and employees explicitly granted `payments.read`.
 * Authorization is enforced at the route level via `authorizePermission("payments.read")`
 * (deny-by-default for counselors).
 */
export async function listScopedPayments(p: Principal) {
  const [paymentsCol, studentsCol, employeesCol] = await Promise.all([
    getCollection<PaymentDoc>(COLLECTIONS.payments),
    getCollection<{
      id: string;
      application_id?: string;
      first_name?: string;
      last_name?: string;
      assigned_counselor_id?: string | null;
    }>(COLLECTIONS.students),
    getCollection<{ id: string; full_name?: string; email?: string }>(COLLECTIONS.employees),
  ]);

  const [rows, students, employees] = await Promise.all([
    paymentsCol
      .find({ organization_id: p.organizationId }, { projection: { _id: 0 } })
      .sort({ updated_at: -1, created_at: -1 })
      .toArray(),
    studentsCol
      .find(
        { organization_id: p.organizationId },
        {
          projection: {
            _id: 0,
            id: 1,
            application_id: 1,
            first_name: 1,
            last_name: 1,
            assigned_counselor_id: 1,
          },
        },
      )
      .toArray(),
    employeesCol
      .find({ organization_id: p.organizationId }, { projection: { _id: 0, id: 1, full_name: 1, email: 1 } })
      .toArray(),
  ]);

  const studentById = new Map(students.map((s) => [s.id, s]));
  const empById = new Map(employees.map((e) => [e.id, e]));

  return rows.map((r) => {
    const totalCents = toCentsAllowZero(r.amount);
    const discountCents = Math.min(totalCents, toCentsAllowZero(r.discount));
    const netCents = Math.max(0, totalCents - discountCents);
    const paidCents = toCentsAllowZero(r.paid_amount);
    const st = studentById.get(r.student_id);
    const studentName = st
      ? [st.first_name, st.last_name].filter(Boolean).join(" ").trim() || st.application_id || st.id
      : r.student_id;
    const assignedEmp = st?.assigned_counselor_id ? empById.get(st.assigned_counselor_id) : undefined;
    return {
      ...stripId(r as unknown as Record<string, unknown>),
      student_name: studentName,
      student_application_id: st?.application_id ?? r.student_id,
      assigned_counselor_id: st?.assigned_counselor_id ?? null,
      assigned_counselor_name: assignedEmp?.full_name ?? null,
      discount: formatCents(discountCents),
      net_payable: formatCents(netCents),
      remaining_balance: formatCents(Math.max(0, netCents - paidCents)),
      recorded_by_name: r.recorded_by_name ?? null,
    };
  });
}

export async function getOrganizationPaymentDashboard(p: Principal) {
  const [paymentsCol, studentsCol, auditCol, usersCol, employeesCol] = await Promise.all([
    getCollection<PaymentDoc>(COLLECTIONS.payments),
    getCollection<{
      id: string;
      application_id?: string;
      first_name?: string;
      last_name?: string;
      assigned_counselor_id?: string | null;
      is_archived?: boolean;
      extra_metadata?: Record<string, unknown> | null;
      created_at?: Date | string;
      updated_at?: Date | string;
    }>(COLLECTIONS.students),
    getCollection<{
      id: string;
      payment_id: string;
      student_id: string;
      actor_id?: string | null;
      actor_name?: string | null;
      event_type: string;
      amount_delta: string;
      previous_paid_amount?: string;
      new_paid_amount?: string;
      previous_status?: string | null;
      new_status?: string | null;
      payment_method?: string | null;
      payment_date?: string | null;
      reference_number?: string | null;
      notes?: string | null;
      created_at: Date | string;
    }>(COLLECTIONS.paymentAuditHistory),
    getCollection<{ id: string; full_name?: string; email?: string }>(COLLECTIONS.users),
    getCollection<{ id: string; user_id?: string; full_name?: string; email?: string }>(
      COLLECTIONS.employees,
    ),
  ]);

  const [paymentRows, studentRows, auditRows, userRows, empRows] = await Promise.all([
    paymentsCol
      .find({ organization_id: p.organizationId }, { projection: { _id: 0 } })
      .sort({ updated_at: -1, created_at: -1 })
      .toArray(),
    studentsCol
      .find(
        { organization_id: p.organizationId, is_archived: { $ne: true } },
        {
          projection: {
            _id: 0,
            id: 1,
            application_id: 1,
            first_name: 1,
            last_name: 1,
            assigned_counselor_id: 1,
            extra_metadata: 1,
            created_at: 1,
            updated_at: 1,
          },
        },
      )
      .toArray(),
    auditCol
      .find({ organization_id: p.organizationId }, { projection: { _id: 0 } })
      .sort({ created_at: -1 })
      .toArray(),
    usersCol
      .find({ organization_id: p.organizationId }, { projection: { _id: 0, id: 1, full_name: 1, email: 1 } })
      .toArray(),
    employeesCol
      .find(
        { organization_id: p.organizationId },
        { projection: { _id: 0, id: 1, user_id: 1, full_name: 1, email: 1 } },
      )
      .toArray(),
  ]);

  const studentById = new Map(studentRows.map((s) => [s.id, s]));
  const userById = new Map(userRows.map((u) => [u.id, u]));
  const empById = new Map(empRows.map((e) => [e.id, e]));
  const empByUserId = new Map(empRows.filter((e) => e.user_id).map((e) => [e.user_id!, e]));

  let totalFeesCents = 0;
  let totalDiscountsCents = 0;
  let totalNetCents = 0;
  let totalCollectedCents = 0;
  let totalOutstandingCents = 0;

  const studentFinancials = new Map<
    string,
    {
      totalCents: number;
      discountCents: number;
      netCents: number;
      paidCents: number;
      remainingCents: number;
      status: "Paid" | "Partially Paid" | "Unpaid" | "Refunded";
    }
  >();

  const enrichedPayments = paymentRows.map((r) => {
    const totalCents = toCentsAllowZero(r.amount);
    const discountCents = Math.min(totalCents, toCentsAllowZero(r.discount));
    const netCents = Math.max(0, totalCents - discountCents);
    const paidCents = toCentsAllowZero(r.paid_amount);
    const remainingCents = Math.max(0, netCents - paidCents);
    const derivedStatus: "Paid" | "Partially Paid" | "Unpaid" | "Refunded" =
      r.status === "Refunded"
        ? "Refunded"
        : paidCents <= 0
          ? "Unpaid"
          : remainingCents <= 0
            ? "Paid"
            : "Partially Paid";

    if (derivedStatus !== "Refunded") {
      totalFeesCents += totalCents;
      totalDiscountsCents += discountCents;
      totalNetCents += netCents;
      totalCollectedCents += paidCents;
      totalOutstandingCents += remainingCents;

      const prevStudent = studentFinancials.get(r.student_id);
      if (prevStudent) {
        const nextTotal = prevStudent.totalCents + totalCents;
        const nextDisc = prevStudent.discountCents + discountCents;
        const nextNet = prevStudent.netCents + netCents;
        const nextPaid = prevStudent.paidCents + paidCents;
        const nextRem = Math.max(0, nextNet - nextPaid);
        studentFinancials.set(r.student_id, {
          totalCents: nextTotal,
          discountCents: nextDisc,
          netCents: nextNet,
          paidCents: nextPaid,
          remainingCents: nextRem,
          status: nextPaid <= 0 ? "Unpaid" : nextRem <= 0 ? "Paid" : "Partially Paid",
        });
      } else {
        studentFinancials.set(r.student_id, {
          totalCents,
          discountCents,
          netCents,
          paidCents,
          remainingCents,
          status: derivedStatus,
        });
      }
    }

    const st = studentById.get(r.student_id);
    const studentName = st
      ? [st.first_name, st.last_name].filter(Boolean).join(" ").trim() || st.application_id || st.id
      : r.student_id;
    const assignedEmp = st?.assigned_counselor_id ? empById.get(st.assigned_counselor_id) : undefined;
    const recUser = r.recorded_by_id ? userById.get(r.recorded_by_id) : undefined;

    return {
      id: r.id,
      student_id: r.student_id,
      student_name: studentName,
      student_application_id: st?.application_id ?? r.student_id,
      assigned_counselor_id: st?.assigned_counselor_id ?? null,
      assigned_counselor_name: assignedEmp?.full_name ?? null,
      category: r.category,
      total_fee: totalCents / 100,
      discount: discountCents / 100,
      net_payable: netCents / 100,
      paid_amount: paidCents / 100,
      remaining_balance: remainingCents / 100,
      status: derivedStatus,
      recorded_by_name: r.recorded_by_name ?? recUser?.full_name ?? "Unattributed / Legacy",
      last_payment_at: r.paid_at ?? r.updated_at ?? r.created_at,
      notes: r.notes ?? null,
      source: "payments" as "payments" | "legacy_metadata",
    };
  });

  // Include only real collection events in transactions (not voided / zero-amount creation stubs)
  const transactions = auditRows
    .filter((a) => {
      if (
        a.event_type === "installment_recorded" ||
        a.event_type === "payment_recorded" ||
        a.event_type === "legacy_opening_balance"
      ) {
        return toCentsAllowZero(a.amount_delta) > 0;
      }
      return false;
    })
    .map((a) => {
      const st = studentById.get(a.student_id);
      const studentName = st
        ? [st.first_name, st.last_name].filter(Boolean).join(" ").trim() || st.application_id || st.id
        : a.student_id;
      const actorUser = a.actor_id ? userById.get(a.actor_id) : undefined;
      const actorEmp = a.actor_id ? empByUserId.get(a.actor_id) : undefined;
      const isLegacyOpening = a.event_type === "legacy_opening_balance";
      const recordedByName = isLegacyOpening
        ? "Unattributed / Legacy"
        : a.actor_name ||
          actorEmp?.full_name ||
          actorUser?.full_name ||
          actorUser?.email ||
          "Unattributed / Legacy";
      const amountCents = toCentsAllowZero(a.amount_delta);
      const dateStr =
        a.payment_date ||
        (a.created_at instanceof Date ? a.created_at.toISOString() : String(a.created_at));
      return {
        id: a.id,
        payment_id: a.payment_id,
        student_id: a.student_id,
        student_name: studentName,
        student_application_id: st?.application_id ?? a.student_id,
        employee_id: isLegacyOpening ? "unattributed" : a.actor_id ?? "unattributed",
        recorded_by_name: recordedByName,
        amount: amountCents / 100,
        payment_method: a.payment_method || (isLegacyOpening ? "Legacy Record" : "Bank Transfer"),
        reference_number: a.reference_number || null,
        payment_date: dateStr,
        status: "Completed",
        notes: a.notes || null,
        created_at: a.created_at instanceof Date ? a.created_at.toISOString() : String(a.created_at),
      };
    });

  // Read-only reconciliation: recover legacy student payment records stored in students.extra_metadata
  // without inventing fake recording attribution or silently overwriting authoritative payment rows.
  let legacyStudentsCount = 0;
  const discrepancies: Array<{
    student_id: string;
    student_name: string;
    payments_paid: number;
    metadata_paid: number;
    difference: number;
  }> = [];

  for (const st of studentRows) {
    const meta = (st.extra_metadata ?? {}) as Record<string, unknown>;
    const metaFee = Number(meta.totalFee ?? meta.total_fee ?? 0) || 0;
    const metaDisc = Number(meta.discount ?? 0) || 0;
    const metaPaid =
      Number(meta.paidAmount ?? meta.paid_amount ?? meta.initialPayment ?? meta.initial_payment ?? 0) ||
      0;

    const totalCents = Math.max(0, Math.round(metaFee * 100));
    const discountCents = Math.min(totalCents, Math.max(0, Math.round(metaDisc * 100)));
    const netCents = Math.max(0, totalCents - discountCents);
    const paidCents = Math.max(0, Math.round(metaPaid * 100));

    const existingFin = studentFinancials.get(st.id);
    if (existingFin) {
      if (paidCents > 0 && Math.abs(existingFin.paidCents - paidCents) > 0) {
        const studentName =
          [st.first_name, st.last_name].filter(Boolean).join(" ").trim() ||
          st.application_id ||
          st.id;
        discrepancies.push({
          student_id: st.id,
          student_name: studentName,
          payments_paid: existingFin.paidCents / 100,
          metadata_paid: paidCents / 100,
          difference: (existingFin.paidCents - paidCents) / 100,
        });
      }
      continue;
    }

    if (totalCents === 0 && paidCents === 0) continue;

    legacyStudentsCount += 1;
    const remainingCents = Math.max(0, netCents - paidCents);
    const derivedStatus: "Paid" | "Partially Paid" | "Unpaid" =
      paidCents <= 0
        ? "Unpaid"
        : remainingCents <= 0
          ? "Paid"
          : "Partially Paid";

    totalFeesCents += totalCents;
    totalDiscountsCents += discountCents;
    totalNetCents += netCents;
    totalCollectedCents += paidCents;
    totalOutstandingCents += remainingCents;

    studentFinancials.set(st.id, {
      totalCents,
      discountCents,
      netCents,
      paidCents,
      remainingCents,
      status: derivedStatus,
    });

    const studentName =
      [st.first_name, st.last_name].filter(Boolean).join(" ").trim() ||
      st.application_id ||
      st.id;
    const assignedEmp = st.assigned_counselor_id ? empById.get(st.assigned_counselor_id) : undefined;
    const tsRaw = st.updated_at ?? st.created_at ?? new Date();
    const tsIso = tsRaw instanceof Date ? tsRaw.toISOString() : String(tsRaw);

    enrichedPayments.push({
      id: `legacy-${st.id}`,
      student_id: st.id,
      student_name: studentName,
      student_application_id: st.application_id ?? st.id,
      assigned_counselor_id: st.assigned_counselor_id ?? null,
      assigned_counselor_name: assignedEmp?.full_name ?? null,
      category: "Consultancy Fee",
      total_fee: totalCents / 100,
      discount: discountCents / 100,
      net_payable: netCents / 100,
      paid_amount: paidCents / 100,
      remaining_balance: remainingCents / 100,
      status: derivedStatus,
      recorded_by_name: "Unattributed / Legacy",
      last_payment_at: tsIso,
      notes: "Recovered from student profile financial fields",
      source: "legacy_metadata",
    });

    if (paidCents > 0) {
      transactions.push({
        id: `legacy-txn-${st.id}`,
        payment_id: `legacy-${st.id}`,
        student_id: st.id,
        student_name: studentName,
        student_application_id: st.application_id ?? st.id,
        employee_id: "unattributed",
        recorded_by_name: "Unattributed / Legacy",
        amount: paidCents / 100,
        payment_method: "Legacy Record",
        reference_number: null,
        payment_date: tsIso,
        status: "Completed",
        notes: "Recovered opening balance from student profile",
        created_at: tsIso,
      });
    }
  }

  let paidCount = 0;
  let partialCount = 0;
  let unpaidCount = 0;
  for (const fin of studentFinancials.values()) {
    if (fin.status === "Paid") paidCount += 1;
    else if (fin.status === "Partially Paid") partialCount += 1;
    else if (fin.status === "Unpaid" && fin.netCents > 0) unpaidCount += 1;
  }

  // Employee-wise collection report (attributed strictly to the recording actor)
  const empMap = new Map<
    string,
    {
      employee_id: string;
      employee_name: string;
      student_ids: Set<string>;
      paid_students: Set<string>;
      partial_students: Set<string>;
      unpaid_students: Set<string>;
      collected_cents: number;
      outstanding_cents: number;
    }
  >();

  for (const t of transactions) {
    const key = t.employee_id || "unattributed";
    let entry = empMap.get(key);
    if (!entry) {
      entry = {
        employee_id: key,
        employee_name: t.recorded_by_name || "Unattributed / Legacy",
        student_ids: new Set(),
        paid_students: new Set(),
        partial_students: new Set(),
        unpaid_students: new Set(),
        collected_cents: 0,
        outstanding_cents: 0,
      };
      empMap.set(key, entry);
    }
    entry.collected_cents += Math.round(t.amount * 100);
    entry.student_ids.add(t.student_id);
  }

  for (const [studentId, fin] of studentFinancials.entries()) {
    const st = studentById.get(studentId);
    const assignedEmp = st?.assigned_counselor_id ? empById.get(st.assigned_counselor_id) : undefined;
    const key = assignedEmp?.user_id || st?.assigned_counselor_id || "unattributed";
    let entry = empMap.get(key);
    if (!entry) {
      entry = {
        employee_id: key,
        employee_name: assignedEmp?.full_name || "Unattributed / Legacy",
        student_ids: new Set(),
        paid_students: new Set(),
        partial_students: new Set(),
        unpaid_students: new Set(),
        collected_cents: 0,
        outstanding_cents: 0,
      };
      empMap.set(key, entry);
    }
    entry.student_ids.add(studentId);
    entry.outstanding_cents += fin.remainingCents;
    if (fin.status === "Paid") entry.paid_students.add(studentId);
    else if (fin.status === "Partially Paid") entry.partial_students.add(studentId);
    else entry.unpaid_students.add(studentId);
  }

  const employeeSummary = [...empMap.values()]
    .map((e) => ({
      employee_id: e.employee_id,
      employee_name: e.employee_name,
      students_handled: e.student_ids.size,
      paid_students: e.paid_students.size,
      partial_students: e.partial_students.size,
      unpaid_students: e.unpaid_students.size,
      amount_collected: e.collected_cents / 100,
      outstanding_amount: e.outstanding_cents / 100,
    }))
    .sort((a, b) => b.amount_collected - a.amount_collected);

  // Monthly collections chart
  const monthMap = new Map<string, number>();
  const methodMap = new Map<string, number>();
  for (const t of transactions) {
    const d = new Date(t.payment_date);
    const monthKey = Number.isNaN(d.getTime())
      ? "Unknown"
      : `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
    monthMap.set(monthKey, (monthMap.get(monthKey) ?? 0) + Math.round(t.amount * 100));
    methodMap.set(
      t.payment_method,
      (methodMap.get(t.payment_method) ?? 0) + Math.round(t.amount * 100),
    );
  }

  const monthlyCollections = [...monthMap.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, cents]) => ({ month, collected: cents / 100 }));

  const methodBreakdown = [...methodMap.entries()]
    .map(([method, cents]) => ({ method, amount: cents / 100 }))
    .sort((a, b) => b.amount - a.amount);

  return {
    summary: {
      total_students: studentRows.length,
      paid_students: paidCount,
      partially_paid_students: partialCount,
      unpaid_students: unpaidCount,
      total_fees: totalFeesCents / 100,
      total_discounts: totalDiscountsCents / 100,
      net_payable: totalNetCents / 100,
      total_collected: totalCollectedCents / 100,
      total_outstanding: totalOutstandingCents / 100,
      total_transactions: transactions.length,
    },
    payments: enrichedPayments,
    transactions,
    employee_summary: employeeSummary,
    monthly_collections: monthlyCollections,
    method_breakdown: methodBreakdown,
    reconciliation: {
      legacy_students_count: legacyStudentsCount,
      discrepancy_count: discrepancies.length,
      discrepancies,
    },
  };
}

/**
 * Record a student installment directly from either the Admin or Employee Update Payment modal.
 * Always attributes the transaction to the authenticated `Principal` (`p.userId`, `p.fullName`).
 */
export async function recordStudentPaymentForPortal(
  p: Principal,
  input: {
    student_id: string;
    total_fee?: number;
    discount?: number;
    amount_paid: number;
    payment_method: string;
    payment_date?: string;
    reference_number?: string;
    notes?: string;
  },
  idempotencyKey: string | undefined,
  meta: { requestId?: string; ipAddress?: string; userAgent?: string },
) {
  const deltaCents = toCents(input.amount_paid);
  const reqHash = crypto.createHash("sha256").update(JSON.stringify(input)).digest("hex");

  const [idemCol, studentsCol, paymentsCol, auditCol] = await Promise.all([
    getCollection<{
      request_hash: string;
      response_status: number;
      response_body: Record<string, unknown>;
    }>(COLLECTIONS.idempotencyKeys),
    getCollection<{
      id: string;
      application_id?: string;
      assigned_counselor_id?: string | null;
      is_archived?: boolean;
      extra_metadata?: Record<string, unknown> | null;
    }>(COLLECTIONS.students),
    getCollection<PaymentDoc>(COLLECTIONS.payments),
    getCollection(COLLECTIONS.paymentAuditHistory),
  ]);

  if (idempotencyKey) {
    const existingIdem = await idemCol.findOne(
      {
        organization_id: p.organizationId,
        scope: "payment.record",
        idempotency_key: idempotencyKey,
      },
      { projection: { _id: 0 } },
    );
    if (existingIdem) {
      if (existingIdem.request_hash !== reqHash) {
        throw new ConflictError("Idempotency key reused with different payload");
      }
      return existingIdem.response_body;
    }
  }

  // Match student by backend UUID or application_id within the organization
  const student = await studentsCol.findOne(
    {
      organization_id: p.organizationId,
      is_archived: { $ne: true },
      $or: [{ id: input.student_id }, { application_id: input.student_id }],
    },
    { projection: { _id: 0, id: 1, application_id: 1, assigned_counselor_id: 1, extra_metadata: 1 } },
  );
  if (!student) throw new NotFoundError("Student not found in database");

  if (
    p.isCounselorOnly &&
    student.assigned_counselor_id &&
    student.assigned_counselor_id !== p.employeeId
  ) {
    throw new ForbiddenError("You are not authorized to record payments for this student");
  }

  const now = new Date();
  const paymentDate = input.payment_date?.trim() || now.toISOString().slice(0, 10);

  const pay = await paymentsCol.findOne(
    {
      organization_id: p.organizationId,
      student_id: student.id,
      status: { $ne: "Refunded" },
    },
    { projection: { _id: 0 } },
  );

  if (!pay) {
    const metaObj = (student.extra_metadata ?? {}) as Record<string, unknown>;
    const legacyFee = Number(metaObj.totalFee ?? metaObj.total_fee ?? 0) || 0;
    const legacyDisc = Number(metaObj.discount ?? 0) || 0;
    const legacyPaid =
      Number(
        metaObj.paidAmount ??
          metaObj.paid_amount ??
          metaObj.initialPayment ??
          metaObj.initial_payment ??
          0,
      ) || 0;
    const openingPaidCents = Math.max(0, Math.round(legacyPaid * 100));

    const totalFeeCents =
      input.total_fee !== undefined && input.total_fee > 0
        ? Math.round(input.total_fee * 100)
        : legacyFee > 0
          ? Math.round(legacyFee * 100)
          : openingPaidCents + deltaCents;
    const discountCents = Math.min(
      totalFeeCents,
      input.discount !== undefined ? toCentsAllowZero(input.discount) : Math.max(0, Math.round(legacyDisc * 100)),
    );
    const netCents = Math.max(0, totalFeeCents - discountCents);
    const nextPaidCents = openingPaidCents + deltaCents;
    if (nextPaidCents > netCents) {
      throw new BadRequestError("Payment exceeds net payable balance");
    }
    const nextStatus = nextPaidCents >= netCents ? "Paid" : "Partially Paid";
    const payId = crypto.randomUUID();
    const orderId = `order_${crypto.randomUUID().replace(/-/g, "").slice(0, 14)}`;
    const newPay: PaymentDoc = {
      id: payId,
      organization_id: p.organizationId,
      student_id: student.id,
      category: "Consultancy Fee",
      amount: formatCents(totalFeeCents),
      discount: formatCents(discountCents),
      paid_amount: formatCents(nextPaidCents),
      currency: "INR",
      status: nextStatus,
      razorpay_order_id: orderId,
      razorpay_payment_id: null,
      recorded_by_id: p.userId,
      recorded_by_name: p.fullName,
      paid_at: now,
      notes: input.notes ?? null,
      created_at: now,
      updated_at: now,
    };
    await paymentsCol.insertOne(newPay);

    if (openingPaidCents > 0) {
      await auditCol.insertOne({
        id: `legacy-txn-${student.id}`,
        organization_id: p.organizationId,
        payment_id: payId,
        student_id: student.id,
        actor_id: null,
        actor_name: "Unattributed / Legacy",
        event_type: "legacy_opening_balance",
        amount_delta: formatCents(openingPaidCents),
        previous_paid_amount: "0.00",
        new_paid_amount: formatCents(openingPaidCents),
        previous_status: "Unpaid",
        new_status: openingPaidCents >= netCents ? "Paid" : "Partially Paid",
        payment_method: "Legacy Record",
        payment_date: paymentDate,
        reference_number: null,
        notes: "Preserved opening balance from student profile",
        created_at: now,
      });
    }

    const txnId = crypto.randomUUID();
    await auditCol.insertOne({
      id: txnId,
      organization_id: p.organizationId,
      payment_id: payId,
      student_id: student.id,
      actor_id: p.userId,
      actor_name: p.fullName,
      event_type: "installment_recorded",
      amount_delta: formatCents(deltaCents),
      previous_paid_amount: formatCents(openingPaidCents),
      new_paid_amount: formatCents(nextPaidCents),
      previous_status: openingPaidCents > 0 ? "Partially Paid" : "Unpaid",
      new_status: nextStatus,
      payment_method: input.payment_method,
      payment_date: paymentDate,
      reference_number: input.reference_number ?? null,
      notes: input.notes ?? null,
      created_at: now,
    });

    await studentsCol.updateOne(
      { id: student.id, organization_id: p.organizationId },
      {
        $set: {
          "extra_metadata.totalFee": totalFeeCents / 100,
          "extra_metadata.discount": discountCents / 100,
          "extra_metadata.paidAmount": nextPaidCents / 100,
          "extra_metadata.paymentStatus": nextStatus,
          updated_at: now,
        },
      },
    );

    const body: Record<string, unknown> = {
      payment_id: payId,
      transaction_id: txnId,
      student_id: student.id,
      total_fee: totalFeeCents / 100,
      discount: discountCents / 100,
      net_payable: netCents / 100,
      paid_amount: nextPaidCents / 100,
      remaining_balance: Math.max(0, netCents - nextPaidCents) / 100,
      status: nextStatus,
      recorded_by_name: p.fullName,
    };

    if (idempotencyKey) {
      await idemCol.insertOne({
        id: crypto.randomUUID(),
        organization_id: p.organizationId,
        actor_id: p.userId,
        scope: "payment.record",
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
      action: "payment.recorded",
      resourceType: "payment",
      resourceId: payId,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      changedFields: { amount_paid: formatCents(deltaCents), status: nextStatus },
    });

    return body;
  }

  const totalFeeCents =
    input.total_fee !== undefined && input.total_fee > 0
      ? Math.max(toCentsAllowZero(pay.amount), Math.round(input.total_fee * 100))
      : toCentsAllowZero(pay.amount);
  const discountCents = Math.min(
    totalFeeCents,
    input.discount !== undefined ? Math.round(input.discount * 100) : toCentsAllowZero(pay.discount),
  );
  const netCents = Math.max(0, totalFeeCents - discountCents);
  const prevPaidCents = toCentsAllowZero(pay.paid_amount);
  const nextPaidCents = prevPaidCents + deltaCents;

  if (nextPaidCents > netCents) {
    throw new BadRequestError("Payment exceeds remaining balance");
  }

  const nextStatus = nextPaidCents >= netCents ? "Paid" : "Partially Paid";
  const updated = await paymentsCol.findOneAndUpdate(
    {
      id: pay.id,
      organization_id: p.organizationId,
      paid_amount: pay.paid_amount,
    },
    {
      $set: {
        amount: formatCents(totalFeeCents),
        discount: formatCents(discountCents),
        paid_amount: formatCents(nextPaidCents),
        status: nextStatus,
        recorded_by_id: p.userId,
        recorded_by_name: p.fullName,
        paid_at: now,
        updated_at: now,
      },
    },
    { returnDocument: "after", projection: { _id: 0 } },
  );
  if (!updated) {
    throw new ConflictError("Payment was modified concurrently; please retry");
  }

  const txnId = crypto.randomUUID();
  await auditCol.insertOne({
    id: txnId,
    organization_id: p.organizationId,
    payment_id: pay.id,
    student_id: student.id,
    actor_id: p.userId,
    actor_name: p.fullName,
    event_type: "installment_recorded",
    amount_delta: formatCents(deltaCents),
    previous_paid_amount: formatCents(prevPaidCents),
    new_paid_amount: formatCents(nextPaidCents),
    previous_status: pay.status,
    new_status: nextStatus,
    payment_method: input.payment_method,
    payment_date: paymentDate,
    reference_number: input.reference_number ?? null,
    notes: input.notes ?? null,
    created_at: now,
  });

  await studentsCol.updateOne(
    { id: student.id, organization_id: p.organizationId },
    {
      $set: {
        "extra_metadata.totalFee": totalFeeCents / 100,
        "extra_metadata.discount": discountCents / 100,
        "extra_metadata.paidAmount": nextPaidCents / 100,
        "extra_metadata.paymentStatus": nextStatus,
        updated_at: now,
      },
    },
  );

  const body: Record<string, unknown> = {
    payment_id: pay.id,
    transaction_id: txnId,
    student_id: student.id,
    total_fee: totalFeeCents / 100,
    discount: discountCents / 100,
    net_payable: netCents / 100,
    paid_amount: nextPaidCents / 100,
    remaining_balance: Math.max(0, netCents - nextPaidCents) / 100,
    status: nextStatus,
    recorded_by_name: p.fullName,
  };

  if (idempotencyKey) {
    await idemCol.insertOne({
      id: crypto.randomUUID(),
      organization_id: p.organizationId,
      actor_id: p.userId,
      scope: "payment.record",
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
    resourceId: pay.id,
    requestId: meta.requestId,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
    changedFields: {
      previous_paid_amount: formatCents(prevPaidCents),
      new_paid_amount: formatCents(nextPaidCents),
      status: nextStatus,
    },
  });

  return body;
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
  input: {
    amount_paid: number;
    reference_number?: string;
    payment_method?: string;
    payment_date?: string;
    notes?: string;
  },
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
    actor_name: p.fullName,
    event_type: "installment_recorded",
    amount_delta: formatCents(deltaCents),
    previous_paid_amount: formatCents(prevPaidCents),
    new_paid_amount: formatCents(nextPaidCents),
    previous_status: pay.status,
    new_status: nextStatus,
    payment_method: input.payment_method ?? "Bank Transfer",
    payment_date: input.payment_date ?? now.toISOString().slice(0, 10),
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

/**
 * Admin-only permanent deletion of a recorded payment transaction.
 * Recalculates the parent payment record and student extra_metadata summary atomically in cents.
 */
export async function deletePaymentTransaction(
  p: Principal,
  transactionId: string,
  meta: { requestId?: string; ipAddress?: string; userAgent?: string },
) {
  if (transactionId.startsWith("legacy-txn-")) {
    throw new BadRequestError(
      "Legacy opening balances recovered from student profiles cannot be deleted as ledger transactions.",
    );
  }

  const [auditCol, paymentsCol, studentsCol] = await Promise.all([
    getCollection<{
      id: string;
      payment_id: string;
      student_id: string;
      event_type: string;
      amount_delta: string;
    }>(COLLECTIONS.paymentAuditHistory),
    getCollection<PaymentDoc>(COLLECTIONS.payments),
    getCollection(COLLECTIONS.students),
  ]);

  const txn = await auditCol.findOne(
    { id: transactionId, organization_id: p.organizationId },
    { projection: { _id: 0 } },
  );
  if (!txn) throw new NotFoundError("Payment transaction not found");

  await auditCol.deleteOne({ id: txn.id, organization_id: p.organizationId });

  const payment = await paymentsCol.findOne(
    { id: txn.payment_id, organization_id: p.organizationId },
    { projection: { _id: 0 } },
  );

  let nextPaidCents = 0;
  let nextStatus: "Paid" | "Partially Paid" | "Unpaid" = "Unpaid";
  let nextRemainingCents = 0;

  if (payment) {
    const remainingTxns = await auditCol
      .find(
        {
          payment_id: payment.id,
          organization_id: p.organizationId,
          event_type: { $in: ["installment_recorded", "payment_recorded", "legacy_opening_balance"] },
        },
        { projection: { _id: 0, amount_delta: 1 } },
      )
      .toArray();

    nextPaidCents = remainingTxns.reduce((sum, r) => sum + toCentsAllowZero(r.amount_delta), 0);
    const totalFeeCents = toCentsAllowZero(payment.amount);
    const discountCents = Math.min(totalFeeCents, toCentsAllowZero(payment.discount));
    const netCents = Math.max(0, totalFeeCents - discountCents);
    nextRemainingCents = Math.max(0, netCents - nextPaidCents);
    nextStatus =
      nextPaidCents <= 0 ? "Unpaid" : nextRemainingCents <= 0 ? "Paid" : "Partially Paid";

    const now = new Date();
    await paymentsCol.updateOne(
      { id: payment.id, organization_id: p.organizationId },
      {
        $set: {
          paid_amount: formatCents(nextPaidCents),
          status: nextStatus,
          updated_at: now,
        },
      },
    );

    await studentsCol.updateOne(
      { id: payment.student_id, organization_id: p.organizationId },
      {
        $set: {
          "extra_metadata.paidAmount": nextPaidCents / 100,
          "extra_metadata.paymentStatus": nextStatus,
          updated_at: now,
        },
      },
    );
  }

  await recordAuditEvent({
    organizationId: p.organizationId,
    actorId: p.userId,
    actorEmail: p.email,
    actorRole: [...p.roles].join(","),
    action: "payment.transaction_deleted",
    resourceType: "payment_transaction",
    resourceId: txn.id,
    requestId: meta.requestId,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
    metadata: {
      payment_id: txn.payment_id,
      student_id: txn.student_id,
      removed_amount: txn.amount_delta,
      recalculated_paid: formatCents(nextPaidCents),
      recalculated_status: nextStatus,
    },
  });

  return {
    deleted: true,
    transaction_id: txn.id,
    payment_id: txn.payment_id,
    paid_amount: nextPaidCents / 100,
    remaining_balance: nextRemainingCents / 100,
    status: nextStatus,
  };
}
