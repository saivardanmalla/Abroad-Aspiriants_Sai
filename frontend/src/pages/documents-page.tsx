import { useCallback, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { DOCUMENTS_QUERY_KEY } from "@/lib/query-client";
import { AlertCircle, Download, Eye, RefreshCw, ShieldCheck, Trash2 } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { DataTable } from "@/components/data-table";
import { FilterSelect } from "@/components/filter-select";
import { StatCard } from "@/components/stat-card";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { DocumentStatusBadge } from "@/components/documents/document-status-badge";
import { DocumentDetailsDrawer } from "@/components/documents/document-details-drawer";
import { DOCUMENT_CATEGORIES, documentStats, statusLabel } from "@/lib/documents";
import {
  deleteBackendDocument,
  downloadBackendDocument,
  fetchBackendDocuments,
  mapBackendDocToStudentDocument,
  verifyBackendDocument,
  type BackendDocumentRow,
} from "@/lib/document-api";
import { useStudentMap, useScopedIds } from "@/lib/scoped";
import { useAppStore } from "@/lib/store";
import { useWorkspace } from "@/lib/workspace";
import type { DocumentStatus, Student, StudentDocument } from "@/lib/types";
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
  const { documents: localDocuments } = useScopedIds();
  const students = useStudentMap();
  const verifyLocal = useAppStore((s) => s.verifyDocument);
  const remove = useAppStore((s) => s.deleteDocuments);
  const { base, role } = useWorkspace();
  const navigate = useNavigate();
  const qc = useQueryClient();

  const {
    data: remoteRows = [],
    isLoading,
    isFetching,
    error: queryError,
    refetch,
  } = useQuery<BackendDocumentRow[]>({
    queryKey: DOCUMENTS_QUERY_KEY,
    queryFn: async () => {
      const rows = await fetchBackendDocuments();
      return Array.isArray(rows) ? rows : [];
    },
    staleTime: 60_000,
  });

  const loading = isLoading || isFetching;
  const error = queryError
    ? queryError instanceof Error
      ? queryError.message
      : "Failed to load documents from database."
    : null;
  const [previewDoc, setPreviewDoc] = useState<StudentDocument | null>(null);

  const [q, setQ] = useState("");
  const [status, setStatus] = useState("all");
  const [category, setCategory] = useState("all");
  const [country, setCountry] = useState("all");
  const [type, setType] = useState("all");
  const [uploadedBy, setUploadedBy] = useState("all");
  const [studentId, setStudentId] = useState("all");
  const [dateRange, setDateRange] = useState("all");
  const [pendingDelete, setPendingDelete] = useState<string[] | null>(null);

  const loadRemoteDocs = useCallback(async () => {
    await qc.invalidateQueries({ queryKey: DOCUMENTS_QUERY_KEY });
    await refetch();
  }, [qc, refetch]);

  const studentsByBackendId = useMemo(() => {
    const map = new Map<string, Student>();
    for (const s of Object.values(students)) {
      map.set(s.id, s);
      if (s.backendId) map.set(s.backendId, s);
    }
    return map;
  }, [students]);

  const documents = useMemo<StudentDocument[]>(() => {
    const remoteMapped = remoteRows.map((row) => {
      const matched =
        studentsByBackendId.get(row.student_id) ||
        (row.student_application_id ? studentsByBackendId.get(row.student_application_id) : undefined);
      return mapBackendDocToStudentDocument(row, matched?.id);
    });
    const remoteIds = new Set(remoteMapped.map((d) => d.id));
    const extras = localDocuments.filter((d) => !remoteIds.has(d.id) && d.fileName);
    return [...remoteMapped, ...extras];
  }, [remoteRows, localDocuments, studentsByBackendId]);

  const nameSuggestions = useMemo(() => {
    const map = new Map<string, { label: string; hint: string }>();
    for (const doc of documents) {
      const student = students[doc.studentId];
      const label = doc.studentName ?? student?.name ?? doc.studentId;
      const key = label.toLowerCase();
      if (map.has(key)) continue;
      map.set(key, { label, hint: student ? student.id : doc.studentApplicationId || doc.type });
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
        .map((id) => {
          const sample = documents.find((d) => d.studentId === id);
          const name = students[id]?.name ?? sample?.studentName ?? id;
          return { value: id, label: `${name} (${id})` };
        })
        .sort((a, b) => a.label.localeCompare(b.label)),
    [documents, students],
  );

  const filtered = useMemo(() => {
    return documents.filter((d) => {
      const student = students[d.studentId];
      const sCountry = student?.country ?? d.studentCountry;
      if (status !== "all" && d.status !== status) return false;
      if (category !== "all" && d.category !== category) return false;
      if (type !== "all" && d.type !== type) return false;
      if (uploadedBy !== "all" && d.uploadedBy !== uploadedBy) return false;
      if (studentId !== "all" && d.studentId !== studentId) return false;
      if (country !== "all" && sCountry !== country) return false;
      if (dateRange !== "all") {
        const t = new Date(d.updatedAt).getTime();
        const days = dateRange === "today" ? 1 : dateRange === "7d" ? 7 : 30;
        if (t < Date.now() - days * 86400000) return false;
      }
      if (q) {
        const sName = student?.name ?? d.studentName ?? "";
        const blob =
          `${sName} ${d.studentId} ${d.studentApplicationId ?? ""} ${d.name} ${d.type} ${d.fileName ?? ""}`.toLowerCase();
        if (!blob.includes(q.toLowerCase())) return false;
      }
      return true;
    });
  }, [documents, students, status, category, type, uploadedBy, country, studentId, dateRange, q]);

  const kpis = useMemo(() => documentStats(documents), [documents]);

  const handleBulkVerify = async (selected: StudentDocument[], clear: () => void) => {
    let ok = 0;
    for (const d of selected) {
      if (d.backendId) {
        try {
          await verifyBackendDocument(d.backendId, "Verified");
          ok += 1;
        } catch (err) {
          toast.error(err instanceof Error ? err.message : `Failed to verify ${d.type}`);
        }
      } else {
        verifyLocal(d.id);
        ok += 1;
      }
    }
    if (ok > 0) {
      toast.success(`Verified ${ok} ${ok === 1 ? "document" : "documents"}`);
      void loadRemoteDocs();
    }
    clear();
  };

  const columns = useMemo<ColumnDef<StudentDocument>[]>(
    () => [
      {
        id: "student",
        header: "Student",
        cell: ({ row }) => {
          const s = students[row.original.studentId];
          const displayName = s?.name ?? row.original.studentName ?? row.original.studentId;
          const displayId = row.original.studentApplicationId ?? row.original.studentId;
          return (
            <span>
              <span className="block font-medium">{displayName}</span>
              <span className="font-mono text-micro text-muted-foreground">{displayId}</span>
            </span>
          );
        },
      },
      {
        id: "document",
        header: "Document",
        cell: ({ row }) => (
          <span>
            <span className="block font-medium">{row.original.type}</span>
            {row.original.fileName && (
              <span className="block max-w-[220px] truncate text-micro text-muted-foreground">
                {row.original.fileName}
              </span>
            )}
          </span>
        ),
      },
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
          <div className="flex items-center justify-end gap-1">
            <Button
              size="xs"
              variant="outline"
              onClick={(e) => {
                e.stopPropagation();
                setPreviewDoc(row.original);
              }}
            >
              <Eye className="size-3.5" /> View
            </Button>
            {row.original.backendId && (
              <Button
                size="xs"
                variant="outline"
                onClick={(e) => {
                  e.stopPropagation();
                  void downloadBackendDocument(
                    row.original.backendId!,
                    row.original.fileName || `${row.original.type}.pdf`,
                  );
                }}
              >
                <Download className="size-3.5" />
              </Button>
            )}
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
          </div>
        ),
      },
    ],
    [students, base, navigate],
  );

  const previewStudent: Student | null = useMemo(() => {
    if (!previewDoc) return null;
    const found = students[previewDoc.studentId];
    if (found) return found;
    return {
      id: previewDoc.studentId,
      name: previewDoc.studentName || previewDoc.studentId,
      email: "",
      phone1: "",
      phone2: "",
      country: (previewDoc.studentCountry || "Germany") as Student["country"],
      branch: "",
      college: "",
      cgpa: 0,
      intake: "",
      intakeStatus: "Current Intake Student",
      employeeId: "",
      status: "Added newly",
      paymentStatus: "Pending",
      twoStep: false,
      germanLanguage: "",
      gmailId: "",
      gmailPassword: "",
      recoveryNumber: "",
      device: "",
      notes: "",
      totalFee: 0,
      paidAmount: 0,
      discount: 0,
      leadType: "Direct",
      avatarHue: 215,
      createdAt: previewDoc.uploadedAt || previewDoc.updatedAt,
      updatedAt: previewDoc.updatedAt,
    };
  }, [previewDoc, students]);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Documents"
        description="Manage student documents uploaded via portal links and staff accounts (live from MongoDB GridFS)."
        actions={
          <Button
            variant="outline"
            size="sm"
            onClick={() => void loadRemoteDocs()}
            disabled={loading}
          >
            <RefreshCw className={`mr-1.5 size-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        }
      />

      {error && (
        <Card className="flex flex-wrap items-center justify-between gap-3 border-destructive/40 bg-destructive/5 p-4 text-sm text-destructive">
          <div className="flex items-center gap-2">
            <AlertCircle className="size-4 shrink-0" />
            <span>{error}</span>
          </div>
          <Button variant="outline" size="xs" onClick={() => void loadRemoteDocs()} disabled={loading}>
            Retry
          </Button>
        </Card>
      )}

      <div className="grid gap-3 grid-cols-2 lg:grid-cols-5">
        <StatCard label="Total Documents" value={kpis.total} />
        <StatCard label="Pending Review" value={kpis.underReview + kpis.uploaded} />
        <StatCard label="Verified" value={kpis.verified} />
        <StatCard label="Rejected" value={kpis.rejected} />
        <StatCard label="Student Uploads" value={kpis.studentUploads} />
      </div>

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
        onRowClick={(d) => setPreviewDoc(d)}
        emptyTitle={loading ? "Loading documents…" : "No documents found"}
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
            {(role === "admin" || role === "employee") && (
              <Button
                size="xs"
                variant="outline"
                onClick={() => void handleBulkVerify(selected, clear)}
              >
                <ShieldCheck className="size-3.5" /> Mark verified
              </Button>
            )}
            <Button
              size="xs"
              variant="outline"
              onClick={() => {
                selected.forEach((d) => {
                  if (d.backendId) {
                    void downloadBackendDocument(d.backendId, d.fileName || `${d.type}.pdf`);
                  }
                });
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
                {students[d.studentId]?.name ?? d.studentName ?? d.studentId}
              </p>
            </div>
            <DocumentStatusBadge status={d.status} />
          </div>
        )}
      />

      {previewDoc && previewStudent && (
        <DocumentDetailsDrawer
          open={Boolean(previewDoc)}
          onOpenChange={(v) => !v && setPreviewDoc(null)}
          document={previewDoc}
          student={previewStudent}
          onStatusChanged={() => void loadRemoteDocs()}
          onReplace={() => {
            setPreviewDoc(null);
            void navigate({ to: `${base}/students/${previewDoc.studentId}?tab=documents` });
          }}
        />
      )}

      <ConfirmDialog
        open={!!pendingDelete}
        onOpenChange={(v) => !v && setPendingDelete(null)}
        title={`Delete ${pendingDelete?.length === 1 ? "document" : `${pendingDelete?.length ?? 0} documents`}?`}
        description="This permanently removes the document metadata and its stored binary file from MongoDB GridFS. This action cannot be undone."
        confirmLabel="Delete"
        onConfirm={() => {
          if (!pendingDelete) return;
          const ids = pendingDelete;
          setPendingDelete(null);
          void (async () => {
            const backendDeleted: string[] = [];
            const localOnly: string[] = [];
            const failed: string[] = [];
            for (const id of ids) {
              const target = documents.find((d) => d.id === id);
              if (target?.backendId) {
                try {
                  await deleteBackendDocument(target.backendId);
                  backendDeleted.push(id);
                } catch {
                  failed.push(id);
                }
              } else {
                localOnly.push(id);
              }
            }
            const confirmedLocal = [...backendDeleted, ...localOnly];
            if (confirmedLocal.length > 0) remove(confirmedLocal);
            if (backendDeleted.length > 0) void loadRemoteDocs();
            if (failed.length > 0) {
              toast.error(
                `Deleted ${confirmedLocal.length}; failed to delete ${failed.length} from database.`,
              );
            } else {
              toast.success(
                `Deleted ${confirmedLocal.length} ${confirmedLocal.length === 1 ? "document" : "documents"}`,
              );
            }
          })();
        }}
      />
    </div>
  );
}
