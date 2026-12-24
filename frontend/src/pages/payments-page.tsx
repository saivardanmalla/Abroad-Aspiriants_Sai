import { useCallback, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { PAYMENTS_DASHBOARD_QUERY_KEY } from "@/lib/query-client";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { AlertCircle, RefreshCw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { apiRequest, ApiError } from "@/lib/api-client";
import { PageHeader } from "@/components/page-header";
import { DataTable } from "@/components/data-table";
import { StatCard } from "@/components/stat-card";
import { PaymentBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useStudentMap } from "@/lib/scoped";
import { useWorkspace } from "@/lib/workspace";
import { formatINR, formatShortDate, relativeTime } from "@/lib/format";
import type { PaymentStatus, Student } from "@/lib/types";
import { UpdatePaymentDialog } from "@/components/payments/update-payment-dialog";

interface DashboardPaymentRow {
  id: string;
  student_id: string;
  student_name: string;
  student_application_id: string;
  assigned_counselor_id: string | null;
  assigned_counselor_name: string | null;
  category: string;
  total_fee: number;
  discount: number;
  net_payable: number;
  paid_amount: number;
  remaining_balance: number;
  status: "Paid" | "Partially Paid" | "Unpaid" | "Refunded";
  recorded_by_name: string;
  last_payment_at: string;
  notes: string | null;
  source?: "payments" | "legacy_metadata";
}

interface DashboardTransaction {
  id: string;
  payment_id: string;
  student_id: string;
  student_name: string;
  student_application_id: string;
  employee_id: string;
  recorded_by_name: string;
  amount: number;
  payment_method: string;
  reference_number: string | null;
  payment_date: string;
  status: string;
  notes: string | null;
  created_at: string;
}

interface EmployeeCollectionRow {
  employee_id: string;
  employee_name: string;
  students_handled: number;
  paid_students: number;
  partial_students: number;
  unpaid_students: number;
  amount_collected: number;
  outstanding_amount: number;
}

interface PaymentDashboardData {
  summary: {
    total_students: number;
    paid_students: number;
    partially_paid_students: number;
    unpaid_students: number;
    total_fees: number;
    total_discounts: number;
    net_payable: number;
    total_collected: number;
    total_outstanding: number;
    total_transactions: number;
  };
  payments: DashboardPaymentRow[];
  transactions: DashboardTransaction[];
  employee_summary: EmployeeCollectionRow[];
  monthly_collections: Array<{ month: string; collected: number }>;
  method_breakdown: Array<{ method: string; amount: number }>;
  reconciliation?: {
    legacy_students_count: number;
    discrepancy_count: number;
    discrepancies: Array<{
      student_id: string;
      student_name: string;
      payments_paid: number;
      metadata_paid: number;
      difference: number;
    }>;
  };
}

const PIE_COLORS = ["#16a34a", "#d97706", "#dc2626"];

function badgeStatus(s: string): PaymentStatus {
  if (s === "Paid") return "Paid";
  if (s === "Partially Paid") return "Partially Paid";
  return "Pending";
}

function inDateRange(dateStr: string, range: string, fromStr = "", toStr = ""): boolean {
  if (range === "all") return true;
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return false;
  if (range === "custom") {
    if (fromStr) {
      const from = new Date(`${fromStr}T00:00:00`);
      if (d < from) return false;
    }
    if (toStr) {
      const to = new Date(`${toStr}T23:59:59.999`);
      if (d > to) return false;
    }
    return true;
  }
  const now = new Date();
  const diffDays = (now.getTime() - d.getTime()) / 86400000;
  if (range === "7d") return diffDays <= 7;
  if (range === "30d") return diffDays <= 30;
  if (range === "90d") return diffDays <= 90;
  if (range === "month") {
    return d.getUTCFullYear() === now.getUTCFullYear() && d.getUTCMonth() === now.getUTCMonth();
  }
  if (range === "year") return d.getUTCFullYear() === now.getUTCFullYear();
  return true;
}

export function PaymentsPage() {
  const students = useStudentMap();
  const { base, role } = useWorkspace();
  const navigate = useNavigate();
  const qc = useQueryClient();

  const {
    data = null,
    isLoading,
    isFetching,
    error: queryError,
    refetch,
  } = useQuery<PaymentDashboardData>({
    queryKey: PAYMENTS_DASHBOARD_QUERY_KEY,
    queryFn: () => apiRequest<PaymentDashboardData>("/payments/dashboard"),
    staleTime: 45_000,
  });

  const loading = isLoading || isFetching;
  const error = queryError
    ? queryError instanceof ApiError
      ? queryError.detail
      : "Failed to load organization payment dashboard."
    : null;

  const [selectedStudent, setSelectedStudent] = useState<Student | null>(null);
  const [pendingDeleteTxn, setPendingDeleteTxn] = useState<DashboardTransaction | null>(null);
  const [deletingTxn, setDeletingTxn] = useState(false);

  const [dateRange, setDateRange] = useState("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [employeeFilter, setEmployeeFilter] = useState("all");
  const [methodFilter, setMethodFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [txnSearch, setTxnSearch] = useState("");

  const loadDashboard = useCallback(async () => {
    await qc.invalidateQueries({ queryKey: PAYMENTS_DASHBOARD_QUERY_KEY });
    await refetch();
  }, [qc, refetch]);

  const filteredTransactions = useMemo(() => {
    const list = data?.transactions ?? [];
    const q = txnSearch.trim().toLowerCase();
    return list.filter((t) => {
      if (!inDateRange(t.payment_date || t.created_at, dateRange, dateFrom, dateTo)) return false;
      if (employeeFilter !== "all" && t.recorded_by_name !== employeeFilter) return false;
      if (methodFilter !== "all" && t.payment_method !== methodFilter) return false;
      if (q) {
        const blob =
          `${t.id} ${t.student_name} ${t.student_application_id} ${t.recorded_by_name} ${t.reference_number ?? ""} ${t.payment_method}`.toLowerCase();
        if (!blob.includes(q)) return false;
      }
      return true;
    });
  }, [data?.transactions, dateRange, dateFrom, dateTo, employeeFilter, methodFilter, txnSearch]);

  const periodCollected = useMemo(
    () => filteredTransactions.reduce((sum, t) => sum + Number(t.amount || 0), 0),
    [filteredTransactions],
  );

  const filteredPayments = useMemo(() => {
    const list = data?.payments ?? [];
    return list.filter((p) => {
      if (statusFilter !== "all" && p.status !== statusFilter) return false;
      if (employeeFilter !== "all" && p.recorded_by_name !== employeeFilter) return false;
      return true;
    });
  }, [data?.payments, statusFilter, employeeFilter]);

  const employeeOptions = useMemo(() => {
    const names = new Set<string>();
    for (const t of data?.transactions ?? []) names.add(t.recorded_by_name);
    for (const e of data?.employee_summary ?? []) names.add(e.employee_name);
    return [...names].filter(Boolean).sort();
  }, [data?.transactions, data?.employee_summary]);

  const methodOptions = useMemo(() => {
    const methods = new Set<string>();
    for (const t of data?.transactions ?? []) methods.add(t.payment_method);
    return [...methods].filter(Boolean).sort();
  }, [data?.transactions]);

  const pieData = useMemo(() => {
    const s = data?.summary;
    if (!s) return [];
    return [
      { name: "Paid", value: s.paid_students },
      { name: "Partially Paid", value: s.partially_paid_students },
      { name: "Unpaid", value: s.unpaid_students },
    ].filter((d) => d.value > 0);
  }, [data?.summary]);

  const paymentColumns = useMemo<ColumnDef<DashboardPaymentRow>[]>(
    () => [
      {
        id: "student",
        header: "Student",
        cell: ({ row }) => (
          <div>
            <p className="font-medium">{row.original.student_name}</p>
            <p className="font-mono text-[11px] text-muted-foreground">
              {row.original.student_application_id}
            </p>
          </div>
        ),
      },
      {
        accessorKey: "total_fee",
        header: "Total fee",
        cell: ({ row }) => formatINR(row.original.total_fee),
      },
      {
        accessorKey: "discount",
        header: "Discount",
        cell: ({ row }) => formatINR(row.original.discount),
      },
      {
        accessorKey: "net_payable",
        header: "Net payable",
        cell: ({ row }) => formatINR(row.original.net_payable),
      },
      {
        accessorKey: "paid_amount",
        header: "Collected (Paid)",
        cell: ({ row }) => formatINR(row.original.paid_amount),
      },
      {
        accessorKey: "remaining_balance",
        header: "Remaining",
        cell: ({ row }) => formatINR(row.original.remaining_balance),
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => <PaymentBadge status={badgeStatus(row.original.status)} />,
      },
      {
        accessorKey: "recorded_by_name",
        header: "Recorded by",
        cell: ({ row }) => row.original.recorded_by_name || "Unattributed / Legacy",
      },
      {
        id: "last",
        header: "Last payment",
        cell: ({ row }) =>
          row.original.last_payment_at ? relativeTime(row.original.last_payment_at) : "—",
      },
      ...(role === "admin"
        ? [
            {
              id: "act",
              header: "",
              cell: ({ row }: { row: { original: DashboardPaymentRow } }) => {
                const st =
                  students[row.original.student_id] ??
                  Object.values(students).find(
                    (s) =>
                      s.backendId === row.original.student_id ||
                      s.id === row.original.student_application_id,
                  );
                return st ? (
                  <Button
                    size="xs"
                    variant="outline"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedStudent(st);
                    }}
                  >
                    Update
                  </Button>
                ) : null;
              },
            },
          ]
        : []),
    ],
    [role, students],
  );

  const transactionColumns = useMemo<ColumnDef<DashboardTransaction>[]>(
    () => [
      {
        id: "txn",
        header: "Transaction ID",
        cell: ({ row }) => (
          <span className="font-mono text-xs">{row.original.id.slice(0, 8).toUpperCase()}</span>
        ),
      },
      {
        id: "student",
        header: "Student",
        cell: ({ row }) => (
          <div>
            <p className="font-medium">{row.original.student_name}</p>
            <p className="font-mono text-[11px] text-muted-foreground">
              {row.original.student_application_id}
            </p>
          </div>
        ),
      },
      {
        accessorKey: "recorded_by_name",
        header: "Recorded by",
      },
      {
        accessorKey: "amount",
        header: "Amount",
        cell: ({ row }) => (
          <span className="font-semibold text-emerald-700">{formatINR(row.original.amount)}</span>
        ),
      },
      {
        accessorKey: "payment_date",
        header: "Date",
        cell: ({ row }) => formatShortDate(row.original.payment_date),
      },
      {
        accessorKey: "payment_method",
        header: "Method",
      },
      {
        accessorKey: "reference_number",
        header: "Reference",
        cell: ({ row }) => row.original.reference_number || "—",
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => (
          <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-xs font-medium text-emerald-700">
            {row.original.status}
          </span>
        ),
      },
      ...(role === "admin"
        ? [
            {
              id: "txnActions",
              header: "",
              enableSorting: false,
              cell: ({ row }: { row: { original: DashboardTransaction } }) =>
                row.original.id.startsWith("legacy-txn-") ? null : (
                  <Button
                    size="xs"
                    variant="ghost"
                    className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                    onClick={(e) => {
                      e.stopPropagation();
                      setPendingDeleteTxn(row.original);
                    }}
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                ),
            },
          ]
        : []),
    ],
    [role],
  );

  const summary = data?.summary;
  const isEndpointMissing = Boolean(error && /endpoint not found/i.test(error));

  const feesVsCollectedData = useMemo(() => {
    if (!summary) return [];
    return [
      { metric: "Total Fees", amount: summary.total_fees },
      { metric: "Net Payable", amount: summary.net_payable },
      { metric: "Collected", amount: summary.total_collected },
      { metric: "Outstanding", amount: summary.total_outstanding },
    ];
  }, [summary]);

  if (loading && !data) {
    return (
      <div className="space-y-5">
        <PageHeader
          title="Payments"
          description="Organization-wide fees, collections, employee contributions, and transaction history (live from MongoDB)."
        />
        <Card className="flex items-center justify-center gap-2 p-12 text-sm text-muted-foreground">
          <RefreshCw className="size-4 animate-spin" />
          Loading organization payment data…
        </Card>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="space-y-5">
        <PageHeader
          title="Payments"
          description="Organization-wide fees, collections, employee contributions, and transaction history (live from MongoDB)."
          actions={
            <Button variant="outline" size="sm" onClick={() => void loadDashboard()} disabled={loading}>
              <RefreshCw className={`mr-1.5 size-3.5 ${loading ? "animate-spin" : ""}`} />
              Retry
            </Button>
          }
        />
        <Card className="border-destructive/40 bg-destructive/5 p-6">
          <div className="flex items-start gap-3">
            <AlertCircle className="mt-0.5 size-5 shrink-0 text-destructive" />
            <div className="space-y-2">
              <p className="font-semibold text-destructive">Unable to load payment dashboard</p>
              <p className="text-sm text-muted-foreground">
                {error}
                {isEndpointMissing
                  ? " — The deployed backend service does not yet expose GET /api/v1/payments/dashboard. Please redeploy the Render backend from the latest main branch and retry."
                  : ""}
              </p>
              <Button variant="outline" size="sm" onClick={() => void loadDashboard()} disabled={loading}>
                <RefreshCw className={`mr-1.5 size-3.5 ${loading ? "animate-spin" : ""}`} />
                Retry
              </Button>
            </div>
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Payments"
        description="Organization-wide fees, collections, employee contributions, and transaction history (live from MongoDB)."
        actions={
          <Button
            variant="outline"
            size="sm"
            onClick={() => void loadDashboard()}
            disabled={loading}
          >
            <RefreshCw className={`mr-1.5 size-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        }
      />

      {error && (
        <Card className="flex flex-wrap items-center justify-between gap-2 border-destructive/40 bg-destructive/5 p-4 text-sm text-destructive">
          <span>{error}</span>
          <Button variant="outline" size="xs" onClick={() => void loadDashboard()} disabled={loading}>
            Retry
          </Button>
        </Card>
      )}

      {data?.reconciliation &&
        (data.reconciliation.legacy_students_count > 0 ||
          data.reconciliation.discrepancy_count > 0) && (
          <Card className="border-amber-500/40 bg-amber-500/5 p-3 text-xs text-amber-900 dark:text-amber-200">
            {data.reconciliation.legacy_students_count > 0 && (
              <span>
                Recovered {data.reconciliation.legacy_students_count} legacy student payment{" "}
                {data.reconciliation.legacy_students_count === 1 ? "record" : "records"} from
                student profile data (shown as &ldquo;Unattributed / Legacy&rdquo;).
              </span>
            )}
            {data.reconciliation.discrepancy_count > 0 && (
              <span className="ml-2 font-medium">
                {data.reconciliation.discrepancy_count}{" "}
                {data.reconciliation.discrepancy_count === 1 ? "discrepancy" : "discrepancies"}{" "}
                detected between payment ledger and student profile fields.
              </span>
            )}
          </Card>
        )}

      <div className="grid gap-3 grid-cols-2 md:grid-cols-5">
        <StatCard label="Total students" value={String(summary?.total_students ?? 0)} />
        <StatCard label="Fully paid" value={String(summary?.paid_students ?? 0)} />
        <StatCard label="Partially paid" value={String(summary?.partially_paid_students ?? 0)} />
        <StatCard label="Unpaid" value={String(summary?.unpaid_students ?? 0)} />
        <StatCard label="Transactions" value={String(summary?.total_transactions ?? 0)} />
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <StatCard label="Total fees" value={formatINR(summary?.total_fees ?? 0)} />
        <StatCard label="Total discounts" value={formatINR(summary?.total_discounts ?? 0)} />
        <StatCard label="Net payable" value={formatINR(summary?.net_payable ?? 0)} />
        <StatCard
          label={dateRange === "all" ? "Total collected" : "Period collected"}
          value={formatINR(dateRange === "all" ? (summary?.total_collected ?? 0) : periodCollected)}
        />
        <StatCard label="Outstanding (all time)" value={formatINR(summary?.total_outstanding ?? 0)} />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Select value={dateRange} onValueChange={setDateRange}>
          <SelectTrigger className="w-[160px]">
            <SelectValue placeholder="Date range" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Time</SelectItem>
            <SelectItem value="7d">Last 7 Days</SelectItem>
            <SelectItem value="30d">Last 30 Days</SelectItem>
            <SelectItem value="90d">Last 90 Days</SelectItem>
            <SelectItem value="month">This Month</SelectItem>
            <SelectItem value="year">This Year</SelectItem>
            <SelectItem value="custom">Custom Range</SelectItem>
          </SelectContent>
        </Select>

        {dateRange === "custom" && (
          <div className="flex items-center gap-2">
            <Input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="w-[150px]"
              aria-label="From date"
            />
            <span className="text-xs text-muted-foreground">to</span>
            <Input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="w-[150px]"
              aria-label="To date"
            />
          </div>
        )}

        <Select value={employeeFilter} onValueChange={setEmployeeFilter}>
          <SelectTrigger className="w-[200px]">
            <SelectValue placeholder="All employees" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All employees</SelectItem>
            {employeeOptions.map((name) => (
              <SelectItem key={name} value={name}>
                {name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-[160px]">
            <SelectValue placeholder="All statuses" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All statuses</SelectItem>
            <SelectItem value="Paid">Paid</SelectItem>
            <SelectItem value="Partially Paid">Partially Paid</SelectItem>
            <SelectItem value="Unpaid">Unpaid</SelectItem>
          </SelectContent>
        </Select>

        <Select value={methodFilter} onValueChange={setMethodFilter}>
          <SelectTrigger className="w-[170px]">
            <SelectValue placeholder="All methods" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All methods</SelectItem>
            {methodOptions.map((m) => (
              <SelectItem key={m} value={m}>
                {m}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <Tabs defaultValue="transactions" className="space-y-4">
        <TabsList>
          <TabsTrigger value="transactions">Transactions ({filteredTransactions.length})</TabsTrigger>
          <TabsTrigger value="students">Student Balances ({filteredPayments.length})</TabsTrigger>
          <TabsTrigger value="employees">
            Employee Collections ({data?.employee_summary.length ?? 0})
          </TabsTrigger>
          <TabsTrigger value="charts">Charts</TabsTrigger>
        </TabsList>

        <TabsContent value="transactions" className="space-y-3">
          <Input
            placeholder="Search transaction, student, employee, reference…"
            value={txnSearch}
            onChange={(e) => setTxnSearch(e.target.value)}
            className="max-w-md"
          />
          <DataTable
            data={filteredTransactions}
            columns={transactionColumns}
            getRowId={(t) => t.id}
            searchPlaceholder="Filter…"
            emptyTitle={loading ? "Loading payments…" : "No payment transactions found"}
          />
        </TabsContent>

        <TabsContent value="students">
          <DataTable
            data={filteredPayments}
            columns={paymentColumns}
            getRowId={(p) => p.id}
            searchPlaceholder="Search student payments…"
            onRowClick={(p) => {
              if (role === "admin") {
                void navigate({ to: `${base}/students/${p.student_application_id || p.student_id}` });
              }
            }}
            emptyTitle={loading ? "Loading student balances…" : "No payment records found"}
            renderMobileCard={(p) => (
              <div className="flex items-center justify-between">
                <div>
                  <p className="font-medium">{p.student_name}</p>
                  <p className="text-xs text-muted-foreground">
                    {formatINR(p.remaining_balance)} remaining · by {p.recorded_by_name}
                  </p>
                </div>
                <PaymentBadge status={badgeStatus(p.status)} />
              </div>
            )}
          />
        </TabsContent>

        <TabsContent value="employees">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Employee-wise Payment Collection</CardTitle>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-xs text-muted-foreground">
                    <th className="py-2 pr-4">Employee</th>
                    <th className="py-2 px-3 text-right">Students Handled</th>
                    <th className="py-2 px-3 text-right">Paid</th>
                    <th className="py-2 px-3 text-right">Partial</th>
                    <th className="py-2 px-3 text-right">Unpaid</th>
                    <th className="py-2 px-3 text-right">Collected</th>
                    <th className="py-2 pl-3 text-right">Outstanding</th>
                  </tr>
                </thead>
                <tbody>
                  {(data?.employee_summary ?? []).length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-muted-foreground">
                        {loading ? "Loading…" : "No employee collection data yet."}
                      </td>
                    </tr>
                  ) : (
                    (data?.employee_summary ?? []).map((emp) => (
                      <tr key={emp.employee_id} className="border-b last:border-0">
                        <td className="py-2.5 pr-4 font-medium">{emp.employee_name}</td>
                        <td className="py-2.5 px-3 text-right tabular-nums">
                          {emp.students_handled}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums text-emerald-700">
                          {emp.paid_students}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums text-amber-700">
                          {emp.partial_students}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums text-destructive">
                          {emp.unpaid_students}
                        </td>
                        <td className="py-2.5 px-3 text-right font-semibold tabular-nums">
                          {formatINR(emp.amount_collected)}
                        </td>
                        <td className="py-2.5 pl-3 text-right tabular-nums">
                          {formatINR(emp.outstanding_amount)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="charts">
          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="text-sm">Collections by Month</CardTitle>
              </CardHeader>
              <CardContent className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data?.monthly_collections ?? []}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="month" fontSize={12} />
                    <YAxis fontSize={12} />
                    <Tooltip formatter={(v) => formatINR(Number(v ?? 0))} />
                    <Bar dataKey="collected" fill="#2563eb" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-sm">Collections by Employee</CardTitle>
              </CardHeader>
              <CardContent className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data?.employee_summary ?? []}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="employee_name" fontSize={11} />
                    <YAxis fontSize={12} />
                    <Tooltip formatter={(v) => formatINR(Number(v ?? 0))} />
                    <Bar dataKey="amount_collected" fill="#16a34a" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-sm">Paid vs Partially Paid vs Unpaid</CardTitle>
              </CardHeader>
              <CardContent className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={pieData} dataKey="value" nameKey="name" outerRadius={85} label>
                      {pieData.map((entry, idx) => (
                        <Cell key={entry.name} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip />
                  </PieChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-sm">Payment Method Breakdown</CardTitle>
              </CardHeader>
              <CardContent className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data?.method_breakdown ?? []}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="method" fontSize={11} />
                    <YAxis fontSize={12} />
                    <Tooltip formatter={(v) => formatINR(Number(v ?? 0))} />
                    <Bar dataKey="amount" fill="#7c3aed" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>

            <Card className="lg:col-span-2">
              <CardHeader>
                <CardTitle className="text-sm">Total Fees vs Net Payable vs Collected vs Outstanding</CardTitle>
              </CardHeader>
              <CardContent className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={feesVsCollectedData}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="metric" fontSize={12} />
                    <YAxis fontSize={12} />
                    <Tooltip formatter={(v) => formatINR(Number(v ?? 0))} />
                    <Bar dataKey="amount" fill="#0f766e" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          </div>
        </TabsContent>
      </Tabs>

      {selectedStudent && (
        <UpdatePaymentDialog
          student={selectedStudent}
          open={!!selectedStudent}
          onOpenChange={(v) => !v && setSelectedStudent(null)}
          onPaymentRecorded={() => void loadDashboard()}
        />
      )}

      <ConfirmDialog
        open={Boolean(pendingDeleteTxn)}
        onOpenChange={(v) => !v && !deletingTxn && setPendingDeleteTxn(null)}
        title="Delete payment transaction?"
        description={`This permanently removes the ₹${pendingDeleteTxn?.amount ?? 0} transaction for ${pendingDeleteTxn?.student_name ?? "student"} and recalculates total paid, remaining balance, and payment status in MongoDB.`}
        confirmLabel={deletingTxn ? "Deleting…" : "Delete transaction"}
        onConfirm={() => {
          if (!pendingDeleteTxn || deletingTxn) return;
          setDeletingTxn(true);
          void apiRequest(`/payments/transactions/${encodeURIComponent(pendingDeleteTxn.id)}`, {
            method: "DELETE",
          })
            .then(() => {
              toast.success("Transaction deleted and balances recalculated");
              setPendingDeleteTxn(null);
              void loadDashboard();
            })
            .catch((err: unknown) => {
              toast.error(err instanceof ApiError ? err.detail : "Failed to delete transaction");
            })
            .finally(() => setDeletingTxn(false));
        }}
      />
    </div>
  );
}
