import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { apiRequest, ApiError } from "@/lib/api-client";
import { EMPLOYEES_QUERY_KEY } from "@/lib/query-client";
import { useNavigate } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { Plus, Trash2 } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { DataTable } from "@/components/data-table";
import { StatCard } from "@/components/stat-card";
import { FormField } from "@/components/form-field";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { PersonAvatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useAppStore } from "@/lib/store";
import { relativeTime } from "@/lib/format";
import { canViewPayments } from "@/lib/access";
import type { User } from "@/lib/types";
import { toast } from "sonner";

const EMPTY = {
  name: "",
  email: "",
  phone: "",
  title: "Counselor",
  department: "Operations",
  password: "",
};

export function EmployeesPage() {
  const employees = useAppStore((s) => s.employees);
  const students = useAppStore((s) => s.students);
  const applications = useAppStore((s) => s.applications);
  const currentUser = useAppStore((s) => s.currentUser);
  const createEmployee = useAppStore((s) => s.createEmployee);
  const updateEmployee = useAppStore((s) => s.updateEmployee);
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState("");
  const [permsByEmployeeId, setPermsByEmployeeId] = useState<Record<string, string[]>>({});
  const [pendingDelete, setPendingDelete] = useState<User | null>(null);
  const [deleting, setDeleting] = useState(false);

  const qc = useQueryClient();
  const { data: serverEmployees } = useQuery<
    Array<{
      id: string;
      email?: string;
      full_name?: string;
      name?: string;
      phone?: string | null;
      department?: string | null;
      designation?: string | null;
      role?: string;
      roles?: string[];
      is_active?: boolean;
      permissions?: string[];
      created_at?: string;
      updated_at?: string;
    }>
  >({
    queryKey: EMPLOYEES_QUERY_KEY,
    queryFn: () => apiRequest("/employees"),
    staleTime: 60_000,
  });

  useEffect(() => {
    if (!Array.isArray(serverEmployees) || serverEmployees.length === 0) return;
    const permMap: Record<string, string[]> = {};
    const mapped: User[] = serverEmployees.map((row) => {
      const isAdmin =
        row.role === "admin" ||
        row.role === "super_admin" ||
        (Array.isArray(row.roles) &&
          (row.roles.includes("admin") || row.roles.includes("super_admin")));
      const perms = Array.isArray(row.permissions) ? row.permissions : [];
      permMap[row.id] = perms;
      return {
        id: row.id,
        name: row.full_name || row.name || row.email || "Employee",
        email: (row.email || "").toLowerCase(),
        phone: row.phone || "",
        role: isAdmin ? "admin" : "employee",
        title: row.designation || (isAdmin ? "Administrator" : "Counselor"),
        department: row.department || "Operations",
        status: row.is_active === false ? "Inactive" : "Active",
        lastActive: row.updated_at || new Date().toISOString(),
        joinedAt: row.created_at || new Date().toISOString(),
        avatarHue: 210,
        canViewPayments:
          isAdmin || perms.includes("payments.read") || perms.includes("payments:read"),
      };
    });
    setPermsByEmployeeId(permMap);
    useAppStore.setState((prev) => {
      const byEmail = new Map(prev.employees.map((e) => [e.email.toLowerCase(), e]));
      for (const emp of mapped) {
        if (!emp.email) continue;
        const existing = byEmail.get(emp.email);
        byEmail.set(emp.email, existing ? { ...existing, ...emp } : emp);
      }
      return { employees: [...byEmail.values()] };
    });
  }, [serverEmployees]);

  const staff = employees.filter((e) => e.role === "employee");
  const stats = {
    total: staff.length,
    active: staff.filter((e) => e.status === "Active").length,
    inactive: staff.filter((e) => e.status === "Inactive").length,
    newThis: staff.filter((e) => Date.now() - new Date(e.joinedAt).getTime() < 30 * 86400000)
      .length,
  };

  const columns = useMemo<ColumnDef<User>[]>(
    () => [
      {
        accessorKey: "name",
        header: "Employee",
        cell: ({ row }) => (
          <span className="inline-flex items-center gap-2">
            <PersonAvatar
              name={row.original.name}
              hue={row.original.avatarHue}
              className="size-7"
            />
            <span>
              <span className="block font-medium">{row.original.name}</span>
              <span className="text-micro text-muted-foreground">{row.original.email}</span>
            </span>
          </span>
        ),
      },
      { accessorKey: "title", header: "Role" },
      {
        id: "students",
        header: "Students",
        cell: ({ row }) => students.filter((s) => s.employeeId === row.original.id).length,
      },
      {
        id: "apps",
        header: "Applications",
        cell: ({ row }) => applications.filter((a) => a.employeeId === row.original.id).length,
      },
      {
        id: "offers",
        header: "Offers",
        cell: ({ row }) =>
          students.filter(
            (s) =>
              s.employeeId === row.original.id &&
              (s.status === "Offered" || s.status === "Got Visa"),
          ).length,
      },
      {
        id: "visa",
        header: "Visa",
        cell: ({ row }) =>
          students.filter((s) => s.employeeId === row.original.id && s.status === "Got Visa")
            .length,
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => (
          <Badge variant={row.original.status === "Active" ? "success" : "secondary"}>
            {row.original.status}
          </Badge>
        ),
      },
      {
        id: "payments",
        header: "Payments",
        cell: ({ row }) => (
          <Badge variant={row.original.canViewPayments ? "success" : "secondary"}>
            {row.original.canViewPayments ? "Allowed" : "Hidden"}
          </Badge>
        ),
      },
      {
        accessorKey: "lastActive",
        header: "Last active",
        cell: ({ row }) => relativeTime(row.original.lastActive),
      },
      ...(currentUser?.role === "admin"
        ? [
            {
              id: "actions",
              header: "",
              enableSorting: false,
              cell: ({ row }: { row: { original: User } }) => {
                const isSelf =
                  row.original.email.toLowerCase() === currentUser.email.toLowerCase() ||
                  row.original.id === currentUser.id;
                if (isSelf) return null;
                return (
                  <Button
                    size="xs"
                    variant="ghost"
                    className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                    aria-label={`Delete ${row.original.name}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      setPendingDelete(row.original);
                    }}
                  >
                    <Trash2 className="size-3.5" />
                    Delete
                  </Button>
                );
              },
            },
          ]
        : []),
    ],
    [students, applications, currentUser],
  );

  async function confirmDeleteEmployee() {
    if (!pendingDelete || deleting) return;
    setDeleting(true);
    try {
      await apiRequest(`/employees/${encodeURIComponent(pendingDelete.id)}`, {
        method: "DELETE",
      });
      useAppStore.setState((prev) => ({
        employees: prev.employees.filter(
          (e) =>
            e.id !== pendingDelete.id &&
            e.email.toLowerCase() !== pendingDelete.email.toLowerCase(),
        ),
      }));
      setPermsByEmployeeId((prev) => {
        const next = { ...prev };
        delete next[pendingDelete.id];
        return next;
      });
      void qc.invalidateQueries({ queryKey: EMPLOYEES_QUERY_KEY });
      toast.success(`Deleted ${pendingDelete.name}`);
      setPendingDelete(null);
    } catch (err: unknown) {
      toast.error(
        err instanceof ApiError ? err.detail : "Failed to delete employee from database.",
      );
    } finally {
      setDeleting(false);
    }
  }

  function patch(partial: Partial<typeof form>) {
    setForm((current) => ({ ...current, ...partial }));
    setError("");
  }

  const [submitting, setSubmitting] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (submitting) return;
    if (currentUser?.role !== "admin") {
      setError("Only an administrator can add employees.");
      return;
    }
    const email = form.email.trim().toLowerCase();
    const fullName = form.name.trim();
    const password = form.password;
    if (!fullName || fullName.length < 2) {
      setError("Name must be at least 2 characters.");
      return;
    }
    if (!email.includes("@")) {
      setError("Enter a valid email address.");
      return;
    }
    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      await apiRequest("/employees", {
        method: "POST",
        body: JSON.stringify({
          email,
          full_name: fullName,
          password,
          role: "employee",
          department: form.department.trim() || "Counseling",
          designation: form.title.trim() || "Counselor",
          phone: form.phone.trim() || undefined,
        }),
      });
      void qc.invalidateQueries({ queryKey: EMPLOYEES_QUERY_KEY });
    } catch (err: unknown) {
      setError(
        err instanceof ApiError ? err.detail : "Failed to create employee account in database.",
      );
      setSubmitting(false);
      return;
    }
    const result = createEmployee({ ...form, email, name: fullName, password: "" });
    setSubmitting(false);
    if (!result.ok) {
      toast.success(`${fullName} can sign in`);
      setOpen(false);
      setForm(EMPTY);
      return;
    }
    toast.success(`${result.employee.name} can sign in`);
    setOpen(false);
    setForm(EMPTY);
    void navigate({ to: `/admin/employees/${result.employee.id}` });
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Employees"
        description="Directory, assignments and performance."
        actions={
          <Button
            onClick={() => {
              setForm(EMPTY);
              setError("");
              setOpen(true);
            }}
          >
            <Plus className="size-4" /> Add employee
          </Button>
        }
      />
      <div className="grid gap-3 sm:grid-cols-4">
        <StatCard label="Total employees" value={stats.total} />
        <StatCard label="Active" value={stats.active} />
        <StatCard label="Inactive" value={stats.inactive} />
        <StatCard label="New this month" value={stats.newThis} />
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Payment section access</CardTitle>
          <CardDescription>
            Only an administrator can choose who sees Payments. Selected employees can open that
            section. Everyone else will not see it in their menu, and opening it directly is
            blocked.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-2">
          {staff.length === 0 && (
            <p className="text-sm text-muted-foreground">Add an employee to grant access.</p>
          )}
          {staff.map((employee) => (
            <div
              key={employee.id}
              className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2.5"
            >
              <span className="flex min-w-0 items-center gap-2.5">
                <PersonAvatar name={employee.name} hue={employee.avatarHue} className="size-8" />
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium">{employee.name}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {employee.title} · {employee.email}
                  </span>
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
                {canViewPayments(employee) ? "Can view" : "No access"}
                <Switch
                  checked={employee.canViewPayments === true}
                  disabled={currentUser?.role !== "admin"}
                  onCheckedChange={(allowed) => {
                    if (currentUser?.role !== "admin") return;
                    const previous = employee.canViewPayments === true;
                    updateEmployee(employee.id, { canViewPayments: allowed });
                    void (async () => {
                      try {
                        const existingPerms = permsByEmployeeId[employee.id];
                        const defaultBasePerms = [
                          "dashboard.view",
                          "students.read",
                          "students.create",
                          "students.update",
                          "applications.read",
                          "applications.create",
                          "applications.update",
                          "documents.read",
                          "documents.upload",
                          "documents.verify",
                          "documents.reject",
                          "universities.read",
                          "eligibility.evaluate",
                          "leads.read",
                          "leads.create",
                          "leads.update",
                          "upload_tokens.manage",
                        ];
                        const basePerms = (
                          existingPerms && existingPerms.length > 0
                            ? existingPerms
                            : defaultBasePerms
                        ).filter((code) => code !== "payments.read" && code !== "payments:read");
                        const nextPerms = allowed ? [...basePerms, "payments.read"] : basePerms;
                        await apiRequest(`/employees/${encodeURIComponent(employee.id)}/permissions`, {
                          method: "PUT",
                          body: JSON.stringify({ permissions: nextPerms }),
                        });
                        setPermsByEmployeeId((prev) => ({ ...prev, [employee.id]: nextPerms }));
                        void qc.invalidateQueries({ queryKey: EMPLOYEES_QUERY_KEY });
                        toast.success(
                          allowed
                            ? `${employee.name} can now open Payments`
                            : `${employee.name} can no longer open Payments`,
                        );
                      } catch (err: unknown) {
                        updateEmployee(employee.id, { canViewPayments: previous });
                        toast.error(
                          err instanceof ApiError
                            ? err.detail
                            : "Failed to update payment access in database.",
                        );
                      }
                    })();
                  }}
                  aria-label={`Payments access for ${employee.name}`}
                />
              </span>
            </div>
          ))}
        </CardContent>
      </Card>
      <DataTable
        data={staff}
        columns={columns}
        getRowId={(e) => e.id}
        searchPlaceholder="Search employees…"
        onRowClick={(e) => void navigate({ to: `/admin/employees/${e.id}` })}
        emptyTitle="No employees found"
        renderMobileCard={(e) => (
          <div className="flex items-center gap-2">
            <PersonAvatar name={e.name} hue={e.avatarHue} />
            <div>
              <p className="font-medium">{e.name}</p>
              <p className="text-xs text-muted-foreground">{e.title}</p>
            </div>
          </div>
        )}
      />

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>New employee</DialogTitle>
            <DialogDescription>
              Creates an active counselor account. They sign in with the email and password you set
              here.
            </DialogDescription>
          </DialogHeader>
          <form id="new-employee" onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
            <FormField label="Name" required className="sm:col-span-2">
              <Input
                value={form.name}
                onChange={(e) => patch({ name: e.target.value })}
                placeholder="Full name"
              />
            </FormField>
            <FormField label="Email" required className="sm:col-span-2">
              <Input
                type="email"
                autoComplete="off"
                value={form.email}
                onChange={(e) => patch({ email: e.target.value })}
                placeholder="name@abroadaspirants.com"
              />
            </FormField>
            <FormField label="Password" required>
              <Input
                type="text"
                autoComplete="new-password"
                value={form.password}
                onChange={(e) => patch({ password: e.target.value })}
                placeholder="At least 4 characters"
              />
            </FormField>
            <FormField label="Phone">
              <Input
                value={form.phone}
                onChange={(e) => patch({ phone: e.target.value })}
                placeholder="Optional"
              />
            </FormField>
            <FormField label="Title">
              <Input value={form.title} onChange={(e) => patch({ title: e.target.value })} />
            </FormField>
            <FormField label="Department">
              <Input
                value={form.department}
                onChange={(e) => patch({ department: e.target.value })}
              />
            </FormField>
            {error && <p className="text-sm text-destructive sm:col-span-2">{error}</p>}
          </form>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="new-employee">
              Create employee
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        onOpenChange={(v) => !v && !deleting && setPendingDelete(null)}
        title={`Delete employee ${pendingDelete?.name ?? ""}?`}
        description="This permanently removes the employee login account and revokes active sessions. Assigned students and historical payment records are preserved."
        confirmLabel={deleting ? "Deleting…" : "Delete employee"}
        onConfirm={() => void confirmDeleteEmployee()}
      />
    </div>
  );
}
