import { useEffect, useMemo, useState } from "react";
import { apiRequest } from "@/lib/api-client";
import { useNavigate } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { PageHeader } from "@/components/page-header";
import { DataTable } from "@/components/data-table";
import { StatCard } from "@/components/stat-card";
import { PaymentBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { FormField } from "@/components/form-field";
import { useAppStore } from "@/lib/store";
import { useScopedIds, useStudentMap } from "@/lib/scoped";
import { useWorkspace } from "@/lib/workspace";
import { formatINR, formatLakhs, relativeTime } from "@/lib/format";
import { settlePayment } from "@/lib/payment";
import type { PaymentRecord, Student } from "@/lib/types";
import { UpdatePaymentDialog } from "@/components/payments/update-payment-dialog";
import { toast } from "sonner";

export function PaymentsPage() {
  const { payments } = useScopedIds();
  const students = useStudentMap();
  const { base } = useWorkspace();
  const navigate = useNavigate();
  const [selectedStudent, setSelectedStudent] = useState<Student | null>(null);

  useEffect(() => {
    let cancelled = false;
    void apiRequest<
      Array<{
        id: string;
        student_id: string;
        total_fee?: number;
        discount?: number;
        paid_amount?: number;
        initial_payment?: number;
        updated_at?: string;
        created_at?: string;
      }>
    >("/payments")
      .then((rows) => {
        if (cancelled || !Array.isArray(rows) || rows.length === 0) return;
        const mapped: PaymentRecord[] = rows.map((row) => {
          const totalFee = Number(row.total_fee ?? 0);
          const discount = Number(row.discount ?? 0);
          const paid = Number(row.paid_amount ?? row.initial_payment ?? 0);
          const remaining = Math.max(0, totalFee - discount - paid);
          const status =
            paid <= 0 ? "Pending" : remaining <= 0 ? "Paid" : "Partially Paid";
          return {
            id: row.id,
            studentId: row.student_id,
            totalFee,
            discount,
            initialPayment: paid,
            remaining,
            status,
            lastPaymentAt: row.updated_at || row.created_at || new Date().toISOString(),
          };
        });
        useAppStore.setState((prev) => {
          const byId = new Map(prev.payments.map((p) => [p.id, p]));
          for (const item of mapped) {
            byId.set(item.id, item);
          }
          return { payments: [...byId.values()] };
        });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const figures = (p: PaymentRecord) => {
    const student = students[p.studentId];
    return settlePayment(
      student?.totalFee ?? p.totalFee,
      student?.discount ?? p.discount,
      student?.paidAmount ?? p.initialPayment,
    );
  };

  const totals = useMemo(() => {
    const rows = payments.map((p) => figures(p));
    return {
      revenue: rows.reduce((n, p) => n + p.totalFee, 0),
      collected: rows.reduce((n, p) => n + p.paidAmount, 0),
      pending: rows.reduce((n, p) => n + p.remaining, 0),
      discounts: rows.reduce((n, p) => n + p.discount, 0),
    };
  }, [payments, students]);

  const columns = useMemo<ColumnDef<PaymentRecord>[]>(
    () => [
      {
        id: "student",
        header: "Student",
        cell: ({ row }) => students[row.original.studentId]?.name ?? row.original.studentId,
      },
      {
        accessorKey: "totalFee",
        header: "Total fee",
        cell: ({ row }) => formatINR(figures(row.original).totalFee),
      },
      {
        accessorKey: "discount",
        header: "Discount",
        cell: ({ row }) => formatINR(figures(row.original).discount),
      },
      {
        id: "payable",
        header: "Net payable",
        cell: ({ row }) => formatINR(figures(row.original).payable),
      },
      {
        accessorKey: "initialPayment",
        header: "Collected (Paid)",
        cell: ({ row }) => formatINR(figures(row.original).paidAmount),
      },
      {
        accessorKey: "remaining",
        header: "Remaining",
        cell: ({ row }) => formatINR(figures(row.original).remaining),
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => <PaymentBadge status={figures(row.original).status} />,
      },
      {
        id: "last",
        header: "Last payment",
        cell: ({ row }) =>
          row.original.lastPayment ? relativeTime(row.original.lastPayment) : "—",
      },
      {
        id: "act",
        header: "",
        cell: ({ row }) => (
          <Button
            size="xs"
            variant="outline"
            onClick={(e) => {
              e.stopPropagation();
              const st = students[row.original.studentId];
              if (st) setSelectedStudent(st);
            }}
          >
            Update
          </Button>
        ),
      },
    ],
    [students],
  );

  return (
    <div className="space-y-5">
      <PageHeader
        title="Payments"
        description="Collected fees, remaining balances and discounts."
      />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Total revenue" value={formatLakhs(totals.revenue)} />
        <StatCard label="Collected" value={formatLakhs(totals.collected)} />
        <StatCard label="Pending" value={formatLakhs(totals.pending)} />
        <StatCard label="Discounts" value={formatLakhs(totals.discounts)} />
      </div>
      <DataTable
        data={payments}
        columns={columns}
        getRowId={(p) => p.id}
        searchPlaceholder="Search payments…"
        onRowClick={(p) => void navigate({ to: `${base}/students/${p.studentId}` })}
        emptyTitle="No payments found"
        renderMobileCard={(p) => (
          <div className="flex items-center justify-between">
            <div>
              <p className="font-medium">{students[p.studentId]?.name}</p>
              <p className="text-xs text-muted-foreground">{formatINR(p.remaining)} remaining</p>
            </div>
            <PaymentBadge status={p.status} />
          </div>
        )}
      />

      {selectedStudent && (
        <UpdatePaymentDialog
          student={selectedStudent}
          open={!!selectedStudent}
          onOpenChange={(v) => !v && setSelectedStudent(null)}
        />
      )}
    </div>
  );
}
