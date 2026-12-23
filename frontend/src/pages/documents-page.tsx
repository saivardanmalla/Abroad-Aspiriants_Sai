import { useEffect, useMemo, useState } from "react";
import { apiRequest } from "@/lib/api-client";
import { useNavigate } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { Download, ShieldCheck, Trash2 } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { DataTable } from "@/components/data-table";
import { FilterSelect } from "@/components/filter-select";
import { StatCard } from "@/components/stat-card";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { DocumentStatusBadge } from "@/components/documents/document-status-badge";
import { DOCUMENT_CATEGORIES, documentStats, statusLabel } from "@/lib/documents";
import { useStudentMap, useScopedIds } from "@/lib/scoped";
import { useAppStore } from "@/lib/store";
import { useWorkspace } from "@/lib/workspace";
import type { DocumentStatus, StudentDocument } from "@/lib/types";
import { COUNTRIES } from "@/lib/types";
import { formatShortDate } from "@/lib/format";
import { toast } from "sonner";

const STATUSES: DocumentStatus[] = [
  "pending",
  "uploaded",
  "under_review",
  "verified",
  "rejected",
  "expired",
];

export function DocumentsPage() {
  const { documents } = useScopedIds();
  const students = useStudentMap();
  const employees = useAppStore((s) => s.employees);
  const verify = useAppStore((s) => s.verifyDocument);
  const remove = useAppStore((s) => s.deleteDocuments);
  const { base, role } = useWorkspace();
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("all");
  const [category, setCategory] = useState("all");
  const [country, setCountry] = useState("all");
  const [type, setType] = useState("all");
  const [uploadedBy, setUploadedBy] = useState("all");
  const [studentId, setStudentId] = useState("all");
  const [dateRange, setDateRange] = useState("all");
  const [pendingDelete, setPendingDelete] = useState<string[] | null>(null);
  const [remoteDocs, setRemoteDocs] = useState<
    Array<{
      id: string;
      student_id: string;
      title: string;
      document_type: string;
      category: string;
      status: string;
      updated_at?: string;
    }>
  >([]);

  useEffect(() => {
    let cancelled = false;
    void apiRequest<
      Array<{
        id: string;
        student_id: string;
        title: string;
        document_type: string;
        category: string;
        status: string;
        updated_at?: string;
      }>
    >("/documents")
      .then((rows) => {
        if (!cancelled && Array.isArray(rows)) setRemoteDocs(rows);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const nameSuggestions = useMemo(() => {
    const map = new Map<string, { label: string; hint: string }>();
    for (const doc of documents) {
      const student = students[doc.studentId];
      const label = student?.name ?? doc.studentId;
      const key = label.toLowerCase();
      if (map.has(key)) continue;
      map.set(key, { label, hint: student ? student.id : doc.type });
    }
    return [...map.values()].sort((a, b) => a.label.localeCompare(b.label));
  }, [documents, students]);
  const types = useMemo(() => [...new Set(documents.map((d) => d.type))].sort(), [documents]);
  const uploaders = useMemo(
    () => [...new Set(documents.map((d) => d.uploadedBy).filter(Boolean))] as string[],
    [documents],
  );
  const studentOptions = useMemo(
    () =>
      [...new Set(documents.map((d) => d.studentId))]
        .map((id) => ({ value: id, label: `${students[id]?.name ?? id} (${id})` }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [documents, students],
  );

  const filtered = useMemo(() => {
    return documents.filter((d) => {
      const student = students[d.studentId];
      if (status !== "all" && d.status !== status) return false;
      if (category !== "all" && d.category !== category) return false;
      if (type !== "all" && d.type !== type) return false;
      if (uploadedBy !== "all" && d.uploadedBy !== uploadedBy) return false;
      if (studentId !== "all" && d.studentId !== studentId) return false;
      if (country !== "all" && student?.country !== country) return false;
      if (dateRange !== "all") {
        const t = new Date(d.updatedAt).getTime();
        const days = dateRange === "today" ? 1 : dateRange === "7d" ? 7 : 30;
        if (t < Date.now() - days * 86400000) return false;
      }
      if (q) {
        const blob =
          `${student?.name ?? ""} ${d.studentId} ${d.name} ${d.type} ${d.fileName ?? ""}`.toLowerCase();
        if (!blob.includes(q.toLowerCase())) return false;
      }
      return true;
    });
  }, [documents, students, status, category, type, uploadedBy, country, studentId, dateRange, q]);

  const kpis = useMemo(() => documentStats(documents), [documents]);

  const columns = useMemo<ColumnDef<StudentDocument>[]>(
    () => [
      {
        id: "student",
        header: "Student",
        cell: ({ row }) => {
          const s = students[row.original.studentId];
          return (
            <span>
              <span className="block font-medium">{s?.name ?? row.original.studentId}</span>
              <span className="font-mono text-micro text-muted-foreground">
                {row.original.studentId}
              </span>
            </span>
          );
        },
      },
      { accessorKey: "type", header: "Document" },
      { accessorKey: "category", header: "Category" },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => <DocumentStatusBadge status={row.original.status} />,
      },
      {
        accessorKey: "uploadedBy",
        header: "Uploaded By",
        cell: ({ row }) => row.original.uploadedBy ?? "—",
      },
      {
        accessorKey: "updatedAt",
        header: "Updated",
        cell: ({ row }) => formatShortDate(row.original.updatedAt),
      },
      {
        id: "actions",
        header: "",
        enableSorting: false,
        cell: ({ row }) => (
          <Button
            size="xs"
            variant="ghost"
            onClick={(e) => {
              e.stopPropagation();
              void navigate({ to: `${base}/students/${row.original.studentId}` });
            }}
          >
            Open
          </Button>
        ),
      },
    ],
    [students, base, navigate],
  );

  return (
    <div className="space-y-5">
      <PageHeader
        title="Documents"
        description="Manage student documents across the organization."
      />
      <div className="grid gap-3 grid-cols-2 lg:grid-cols-5">
        <StatCard label="Total Documents" value={kpis.total} />
        <StatCard label="Pending Review" value={kpis.underReview + kpis.uploaded} />
        <StatCard label="Verified" value={kpis.verified} />
        <StatCard label="Rejected" value={kpis.rejected} />
        <StatCard label="Student Uploads" value={kpis.studentUploads} />
      </div>
      {remoteDocs.length > 0 && (
        <div className="rounded-xl border bg-card p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold">
              Synced MongoDB Uploads ({remoteDocs.length})
            </h2>
            <span className="rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-xs font-medium text-emerald-700">
              Live from MongoDB Atlas
            </span>
          </div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {remoteDocs.map((d) => (
              <div
                key={d.id}
                className="flex items-center justify-between rounded-lg border px-3 py-2 text-sm"
              >
                <div className="min-w-0">
                  <div className="truncate font-medium">{d.title || d.document_type}</div>
                  <div className="truncate text-xs text-muted-foreground">
                    {students[d.student_id]?.name ?? d.student_id} · {d.category}
                  </div>
                </div>
                <span className="ml-2 shrink-0 rounded-full bg-secondary px-2 py-0.5 text-xs">
                  {d.status}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
      <DataTable
        data={filtered}
        columns={columns}
        getRowId={(d) => d.id}
        searchPlaceholder="Search documents…"
        globalFilter={q}
        onGlobalFilterChange={setQ}
        manualFiltering
        suggestions={nameSuggestions}
        selectable
        onRowClick={(d) => void navigate({ to: `${base}/students/${d.studentId}` })}
        emptyTitle="No documents found"
        extraFilters={
          <>
            <FilterSelect
              value={studentId}
              onChange={setStudentId}
              placeholder="Students"
              allLabel="All students"
              options={studentOptions}
              className="w-[220px]"
            />
            <FilterSelect
              value={country}
              onChange={setCountry}
              placeholder="Countries"
              allLabel="All countries"
              options={COUNTRIES}
            />
            <FilterSelect
              value={type}
              onChange={setType}
              placeholder="Document types"
              allLabel="All types"
              options={types}
            />
            <FilterSelect
              value={category}
              onChange={setCategory}
              placeholder="Categories"
              allLabel="All categories"
              options={[...DOCUMENT_CATEGORIES]}
            />
            <FilterSelect
              value={status}
              onChange={setStatus}
              placeholder="Statuses"
              allLabel="All statuses"
              options={STATUSES.map((s) => ({ value: s, label: statusLabel(s) }))}
            />
            <FilterSelect
              value={uploadedBy}
              onChange={setUploadedBy}
              placeholder="Uploaded by"
              allLabel="Anyone"
              options={uploaders}
            />
            <FilterSelect
              value={dateRange}
              onChange={setDateRange}
              placeholder="Updated"
              allLabel="Any date"
              options={[
                { value: "today", label: "Today" },
                { value: "7d", label: "Last 7 days" },
                { value: "30d", label: "Last 30 days" },
              ]}
            />
          </>
        }
        bulkActions={(selected, clear) => (
          <>
            {role === "admin" && (
              <Button
                size="xs"
                variant="outline"
                onClick={() => {
                  selected.forEach((d) => verify(d.id));
                  toast.success("Document verified");
                  clear();
                }}
              >
                <ShieldCheck className="size-3.5" /> Mark verified
              </Button>
            )}
            <Button
              size="xs"
              variant="outline"
              onClick={() => {
                toast.message("Download is available for files stored in this session.");
              }}
            >
              <Download className="size-3.5" /> Download
            </Button>
            {role === "admin" && (
              <Button
                size="xs"
                variant="destructive"
                onClick={() => setPendingDelete(selected.map((d) => d.id))}
              >
                <Trash2 className="size-3.5" /> Delete
              </Button>
            )}
          </>
        )}
        renderMobileCard={(d) => (
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="font-medium">{d.type}</p>
              <p className="text-micro text-muted-foreground">
                {students[d.studentId]?.name ?? d.studentId}
              </p>
            </div>
            <DocumentStatusBadge status={d.status} />
          </div>
        )}
      />
      <ConfirmDialog
        open={!!pendingDelete}
        onOpenChange={(v) => !v && setPendingDelete(null)}
        title="Delete documents?"
        description="This action cannot be undone."
        confirmLabel="Delete"
        onConfirm={() => {
          if (pendingDelete) {
            remove(pendingDelete);
            toast.success("Document deleted");
            setPendingDelete(null);
          }
        }}
      />
    </div>
  );
}
