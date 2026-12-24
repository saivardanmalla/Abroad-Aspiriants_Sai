import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Loader2, Upload } from "lucide-react";
import { Logo } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { DocumentStatusBadge } from "@/components/documents/document-status-badge";
import { DocumentUpload } from "@/components/documents/document-upload";
import { DocumentPreview } from "@/components/documents/document-preview";
import { ConfirmDialog } from "@/components/confirm-dialog";
import {
  documentStats,
  isOverdue,
  isSubmitted,
  MASTER_DOCUMENT_CHECKLIST,
  portalEffectiveStatus,
} from "@/lib/documents";
import { formatShortDate } from "@/lib/format";
import { apiRequest, ApiError } from "@/lib/api-client";
import { useAppStore } from "@/lib/store";
import type { StudentDocument } from "@/lib/types";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

export function StudentUploadPortal({ token }: { token: string }) {
  const hydrated = useAppStore((s) => s.hydrated);
  const portals = useAppStore((s) => s.portals);
  const students = useAppStore((s) => s.students);
  const documents = useAppStore((s) => s.documents);
  const touch = useAppStore((s) => s.touchPortalAccess);
  const log = useAppStore((s) => s.logPortalAccess);

  const portal = portals.find((p) => p.token === token);
  const student = students.find((s) => s.id === portal?.studentId);
  const docs = documents.filter((d) => d.studentId === portal?.studentId);
  const status = portal ? portalEffectiveStatus(portal) : "invalid";

  const [uploadDoc, setUploadDoc] = useState<StudentDocument | null>(null);
  const [viewDoc, setViewDoc] = useState<StudentDocument | null>(null);
  const [replaceConfirm, setReplaceConfirm] = useState<StudentDocument | null>(null);
  const [replaceDoc, setReplaceDoc] = useState<StudentDocument | null>(null);
  const [success, setSuccess] = useState<StudentDocument | null>(null);

  const [remoteState, setRemoteState] = useState<
    | { status: "loading" }
    | { status: "error"; kind: "invalid" | "expired" | "revoked"; message: string }
    | {
        status: "ready";
        studentName: string;
        intake: string;
        expiresAt: string;
        allowedCategories: string[];
        documents: Array<{
          id: string;
          title: string;
          category: string;
          document_type: string;
          status: string;
        }>;
      }
  >({ status: "loading" });
  const [remoteFile, setRemoteFile] = useState<File | null>(null);
  const [remoteCategory, setRemoteCategory] = useState("Identity");
  const [remoteTitle, setRemoteTitle] = useState("Passport");
  const [uploadingItems, setUploadingItems] = useState<Record<string, boolean>>({});
  const [previewUrls, setPreviewUrls] = useState<Record<string, string>>({});
  const previewUrlsRef = useRef<Record<string, string>>({});
  previewUrlsRef.current = previewUrls;

  useEffect(() => {
    return () => {
      for (const url of Object.values(previewUrlsRef.current)) {
        URL.revokeObjectURL(url);
      }
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setRemoteState({ status: "loading" });
    void apiRequest<{
      student: { first_name: string; last_name: string; intake: string };
      documents: Array<{
        id: string;
        title: string;
        category: string;
        document_type: string;
        status: string;
      }>;
      allowed_categories: string[];
      expires_at: string;
    }>(`/documents/portal/${encodeURIComponent(token)}`, { method: "GET" }, false)
      .then((data) => {
        if (cancelled) return;
        setRemoteState({
          status: "ready",
          studentName: [data.student.first_name, data.student.last_name]
            .filter((part) => typeof part === "string" && part.trim().length > 0 && part !== "undefined")
            .join(" ")
            .trim() || "Student",
          intake: data.student.intake || "",
          expiresAt: data.expires_at || "",
          allowedCategories: data.allowed_categories ?? [],
          documents: data.documents ?? [],
        });
        if (data.allowed_categories?.length) {
          setRemoteCategory(data.allowed_categories[0]!);
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const message =
          err instanceof ApiError ? err.detail : "Unable to verify portal link.";
        const detail = message.toLowerCase();
        const kind = detail.includes("expired")
          ? "expired"
          : detail.includes("revoked")
            ? "revoked"
            : "invalid";
        setRemoteState({ status: "error", kind, message });
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  const touched = useRef(false);
  useEffect(() => {
    if (!hydrated || !portal || touched.current) return;
    if (portalEffectiveStatus(portal) !== "active") return;
    touched.current = true;
    touch(token);
  }, [hydrated, portal, token, touch]);

  const stats = useMemo(() => documentStats(docs), [docs]);

  if (!hydrated) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-lg flex-col gap-4 px-4 py-10">
        <div className="h-8 w-40 rounded-md bg-secondary skeleton-shimmer" />
        <div className="h-28 rounded-xl bg-secondary skeleton-shimmer" />
        <div className="h-64 rounded-xl bg-secondary skeleton-shimmer" />
      </main>
    );
  }

  if (!portal || !student) {
    if (remoteState.status === "loading") {
      return (
        <main className="mx-auto flex min-h-dvh max-w-lg flex-col gap-4 px-4 py-10">
          <div className="h-8 w-40 rounded-md bg-secondary skeleton-shimmer" />
          <div className="h-28 rounded-xl bg-secondary skeleton-shimmer" />
          <div className="h-64 rounded-xl bg-secondary skeleton-shimmer" />
        </main>
      );
    }
    if (remoteState.status === "ready") {
      async function handleRemoteUpload() {
        if (!remoteFile) return;
        const uploadKey = remoteTitle || remoteFile.name;
        setUploadingItems((prev) => ({ ...prev, [uploadKey]: true }));
        try {
          const qs = new URLSearchParams({
            file_name: remoteFile.name,
            category: remoteCategory,
            document_type: remoteTitle || remoteCategory,
            title: remoteTitle || remoteFile.name,
          });
          const uploaded = await apiRequest<{
            document_id: string;
            file_name: string;
          }>(
            `/documents/portal/${encodeURIComponent(token)}/upload?${qs.toString()}`,
            {
              method: "POST",
              headers: { "Content-Type": remoteFile.type || "application/pdf" },
              body: remoteFile,
            },
            false,
          );
          toast.success(`${uploaded.file_name} uploaded securely`);
          setRemoteFile(null);
          setRemoteState((prev) =>
            prev.status === "ready"
              ? {
                  ...prev,
                  documents: [
                    {
                      id: uploaded.document_id,
                      title: remoteTitle || remoteFile.name,
                      category: remoteCategory,
                      document_type: remoteTitle || remoteCategory,
                      status: "Uploaded",
                    },
                    ...prev.documents,
                  ],
                }
              : prev,
          );
        } catch (err: unknown) {
          const msg = err instanceof ApiError ? err.detail : "Network error while uploading document";
          toast.error(msg);
        } finally {
          setUploadingItems((prev) => {
            const next = { ...prev };
            delete next[uploadKey];
            return next;
          });
        }
      }

          const uploadedCount = MASTER_DOCUMENT_CHECKLIST.filter((item) =>
            remoteState.documents.some(
              (d) =>
                (d.title || "").trim().toLowerCase() === item.name.trim().toLowerCase() ||
                (d.document_type || "").trim().toLowerCase() === item.name.trim().toLowerCase(),
            ),
          ).length;
          const totalCount = MASTER_DOCUMENT_CHECKLIST.length;
          const pct = totalCount ? Math.round((uploadedCount / totalCount) * 100) : 0;

          async function uploadChecklistItem(item: { name: string; category: string }, file: File) {
            setUploadingItems((prev) => ({ ...prev, [item.name]: true }));
            try {
              const qs = new URLSearchParams({
                file_name: file.name,
                category: item.category,
                document_type: item.name,
                title: item.name,
              });
              const uploaded = await apiRequest<{
                document_id: string;
                file_name: string;
              }>(
                `/documents/portal/${encodeURIComponent(token)}/upload?${qs.toString()}`,
                {
                  method: "POST",
                  headers: { "Content-Type": file.type || "application/pdf" },
                  body: file,
                },
                false,
              );
              toast.success(`${item.name} uploaded securely`);
              const objectUrl = URL.createObjectURL(file);
              setPreviewUrls((prev) => {
                if (prev[item.name]) URL.revokeObjectURL(prev[item.name]!);
                return { ...prev, [item.name]: objectUrl };
              });
              setRemoteState((prev) =>
                prev.status === "ready"
                  ? {
                      ...prev,
                      documents: [
                        {
                          id: uploaded.document_id,
                          title: item.name,
                          category: item.category,
                          document_type: item.name,
                          status: "Uploaded",
                        },
                        ...prev.documents,
                      ],
                    }
                  : prev,
              );
            } catch (err: unknown) {
              const msg =
                err instanceof ApiError ? err.detail : "Network error while uploading document";
              toast.error(msg);
            } finally {
              setUploadingItems((prev) => {
                const next = { ...prev };
                delete next[item.name];
                return next;
              });
            }
          }

          return (
            <main className="mx-auto flex min-h-dvh max-w-2xl flex-col gap-5 px-4 py-8">
              <div className="flex items-start justify-between">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Abroad Aspirants
                  </p>
                  <p className="text-base font-semibold">Student Document Portal</p>
                  <h1 className="mt-2 text-lg font-bold">{remoteState.studentName}</h1>
                  <p className="text-sm text-muted-foreground">
                    {remoteState.intake ? remoteState.intake : "Student Document Portal"}
                    {remoteState.expiresAt && formatShortDate(remoteState.expiresAt)
                      ? ` · Expires ${formatShortDate(remoteState.expiresAt)}`
                      : ""}
                  </p>
                </div>
                <Logo />
              </div>

              <div className="space-y-2">
                <h2 className="text-lg font-semibold">Complete your document submission</h2>
                <p className="text-sm text-muted-foreground">
                  {uploadedCount} / {totalCount} documents submitted
                </p>
                <Progress value={pct} className="h-2" />
                <p className="text-xs text-muted-foreground">
                  {totalCount - uploadedCount} documents remaining
                </p>
              </div>

              <Card className="grid grid-cols-2 gap-4 p-4">
                <div>
                  <p className="text-xs text-muted-foreground">Document completion</p>
                  <p className="text-xl font-bold">
                    {uploadedCount} / {totalCount}
                  </p>
                  <p className="text-xs text-muted-foreground">{pct}%</p>
                </div>
                <div className="grid gap-1 text-xs text-muted-foreground">
                  <span>
                    {remoteState.documents.filter((d) => d.status === "Verified").length} Verified
                  </span>
                  <span>
                    {remoteState.documents.filter((d) => d.status === "Under Review").length} Under
                    Review
                  </span>
                  <span>{totalCount - uploadedCount} Pending</span>
                </div>
              </Card>

              <div className="space-y-3">
                <h3 className="text-sm font-semibold">Required documents</h3>
                {MASTER_DOCUMENT_CHECKLIST.map((item) => {
                  const matched = remoteState.documents.find(
                    (d) =>
                      (d.title || "").trim().toLowerCase() === item.name.trim().toLowerCase() ||
                      (d.document_type || "").trim().toLowerCase() ===
                        item.name.trim().toLowerCase(),
                  );
                  const isItemUploading = Boolean(uploadingItems[item.name]);
                  return (
                    <Card key={item.name} className="flex flex-col gap-3 p-4">
                      <div className="flex items-start justify-between gap-3">
                        <p className="text-sm font-semibold">{item.name}</p>
                        <span
                          className={cn(
                            "shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium",
                            matched
                              ? "bg-emerald-500/10 text-emerald-700"
                              : "bg-secondary text-muted-foreground",
                          )}
                        >
                          {matched ? `✓ ${matched.status || "Submitted"}` : "! Pending"}
                        </span>
                      </div>
                      <div className="flex w-full flex-wrap items-center justify-between gap-2">
                        <label
                          aria-busy={isItemUploading}
                          className={cn(
                            "inline-flex w-fit items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground",
                            isItemUploading
                              ? "cursor-not-allowed opacity-70"
                              : "cursor-pointer hover:bg-primary/90",
                          )}
                        >
                          {isItemUploading ? (
                            <Loader2 className="size-3.5 animate-spin" />
                          ) : (
                            <Upload className="size-3.5" />
                          )}
                          {isItemUploading
                            ? "Uploading..."
                            : matched
                              ? "Replace"
                              : "Upload"}
                          <input
                            type="file"
                            className="hidden"
                            accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                            disabled={isItemUploading}
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              if (f) void uploadChecklistItem(item, f);
                              e.target.value = "";
                            }}
                          />
                        </label>
                        {previewUrls[item.name] && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="ml-auto h-8 text-xs"
                            onClick={() => window.open(previewUrls[item.name], "_blank", "noopener,noreferrer")}
                          >
                            Preview
                          </Button>
                        )}
                      </div>
                    </Card>
                  );
                })}
              </div>
            </main>
          );
    }
    if (remoteState.kind === "expired") {
      return (
        <GateShell>
          <h1 className="text-xl font-semibold">This document portal has expired.</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Please contact your counselor for a new link.
          </p>
        </GateShell>
      );
    }
    if (remoteState.kind === "revoked") {
      return (
        <GateShell>
          <h1 className="text-xl font-semibold">Access revoked.</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            This document portal is no longer active.
          </p>
        </GateShell>
      );
    }
    return (
      <GateShell>
        <h1 className="text-xl font-semibold">Invalid portal link.</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Please request a new link from your counselor.
        </p>
      </GateShell>
    );
  }

  if (status === "expired") {
    return (
      <GateShell>
        <h1 className="text-xl font-semibold">This document portal has expired.</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Please contact your counselor for a new link.
        </p>
      </GateShell>
    );
  }

  if (status === "revoked") {
    return (
      <GateShell>
        <h1 className="text-xl font-semibold">Access revoked.</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          This document portal is no longer active.
        </p>
      </GateShell>
    );
  }

  const required = docs.filter((d) => d.required);
  const allIn = stats.remaining === 0 && stats.requiredTotal > 0;
  const perms = portal.permissions;

  return (
    <div className="min-h-dvh bg-background">
      <header className="border-b bg-card">
        <div className="mx-auto flex max-w-lg items-center justify-between px-4 py-4">
          <div>
            <p className="text-micro font-medium uppercase tracking-[0.16em] text-muted-foreground">
              Abroad Aspirants
            </p>
            <p className="text-sm font-semibold">Student Document Portal</p>
          </div>
          <Logo compact />
        </div>
        <div className="mx-auto max-w-lg px-4 pb-4">
          <p className="font-semibold">{student.name}</p>
          <p className="font-mono text-micro text-muted-foreground">{student.id}</p>
          <p className="text-sm text-muted-foreground">
            {student.country} · {student.intake}
          </p>
        </div>
      </header>

      <main className="mx-auto max-w-lg space-y-5 px-4 py-6">
        <section>
          <h1 className="text-lg font-semibold">Complete your document submission</h1>
          <p className="mt-1 text-sm tabular-nums text-muted-foreground">
            {stats.complete} / {stats.requiredTotal} documents submitted
          </p>
          <Progress value={stats.percent} className="mt-3 h-2" />
          <p className="mt-2 text-sm text-muted-foreground">
            {stats.remaining} documents remaining
          </p>
        </section>

        <Card className="grid grid-cols-2 gap-3 p-4 text-sm">
          <div>
            <p className="text-xs text-muted-foreground">Document completion</p>
            <p className="text-lg font-semibold tabular-nums">
              {stats.complete} / {stats.requiredTotal}
            </p>
            <p className="text-micro text-muted-foreground">{stats.percent}%</p>
          </div>
          <div className="grid gap-1 text-micro">
            <p>{stats.verified} Verified</p>
            <p>{stats.underReview} Under Review</p>
            <p>{stats.pending} Pending</p>
          </div>
        </Card>

        {allIn && (
          <div className="rounded-xl border border-success/30 bg-success/5 p-4">
            <p className="flex items-center gap-2 font-semibold text-success">
              <Check className="size-4" /> Documents submitted
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              You have completed all currently requested documents. Your documents are now available
              to the counselor for review.
            </p>
          </div>
        )}

        {docs.length === 0 && (
          <Card className="p-6 text-center">
            <p className="font-medium">No documents requested yet.</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Your counselor has not requested any documents.
            </p>
          </Card>
        )}

        {required.length > 0 && (
          <section>
            <h2 className="mb-2 text-sm font-semibold">Required documents</h2>
            <div className="grid gap-2">
              {required.map((doc) => (
                <StudentDocRow
                  key={doc.id}
                  doc={doc}
                  perms={perms}
                  onUpload={() => setUploadDoc(doc)}
                  onView={() => setViewDoc(doc)}
                  onReplace={() => setReplaceConfirm(doc)}
                />
              ))}
            </div>
          </section>
        )}

        {docs.some((d) => !d.required) && (
          <section>
            <h2 className="mb-2 text-sm font-semibold">Optional documents</h2>
            <div className="grid gap-2">
              {docs
                .filter((d) => !d.required)
                .map((doc) => (
                  <StudentDocRow
                    key={doc.id}
                    doc={doc}
                    perms={perms}
                    onUpload={() => setUploadDoc(doc)}
                    onView={() => setViewDoc(doc)}
                    onReplace={() => setReplaceConfirm(doc)}
                  />
                ))}
            </div>
          </section>
        )}

        <p className="pb-8 text-center text-micro text-muted-foreground">
          Need help? Contact your counselor. Access is configured by your counselor.
        </p>
      </main>

      <DocumentUpload
        open={!!uploadDoc}
        onOpenChange={(v) => !v && setUploadDoc(null)}
        student={student}
        presetType={uploadDoc?.type}
        replaceOf={uploadDoc ?? undefined}
        asStudent
        onUploaded={(doc) => {
          setSuccess(doc);
          log(portal.id, `uploaded ${doc.fileName ?? doc.type}`, student.name);
        }}
      />
      <DocumentUpload
        open={!!replaceDoc}
        onOpenChange={(v) => !v && setReplaceDoc(null)}
        student={student}
        replaceOf={replaceDoc ?? undefined}
        asStudent
        onUploaded={(doc) => {
          setSuccess(doc);
          log(portal.id, `replaced ${doc.fileName ?? doc.type}`, student.name);
        }}
      />
      <ConfirmDialog
        open={!!replaceConfirm}
        onOpenChange={(v) => !v && setReplaceConfirm(null)}
        title="Replace document?"
        description="The new file will become the latest version."
        confirmLabel="Upload replacement"
        destructive={false}
        onConfirm={() => {
          setReplaceDoc(replaceConfirm);
          setReplaceConfirm(null);
        }}
      />

      {viewDoc && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-background p-4">
          <div className="mx-auto max-w-lg">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-semibold">{viewDoc.fileName || viewDoc.name}</h2>
              <Button variant="outline" size="sm" onClick={() => setViewDoc(null)}>
                Close
              </Button>
            </div>
            <DocumentPreview doc={viewDoc} />
          </div>
        </div>
      )}

      {success && (
        <div className="fixed inset-0 z-50 flex items-end bg-foreground/20 p-4 sm:items-center sm:justify-center">
          <Card className="w-full max-w-md p-5">
            <p className="flex items-center gap-2 font-semibold text-success">
              <Check className="size-4" /> Document uploaded successfully
            </p>
            <p className="mt-2 text-sm">{success.fileName}</p>
            <p className="text-micro text-muted-foreground">Submitted just now</p>
            <p className="mt-3 text-sm">
              Status: <DocumentStatusBadge status="under_review" />
            </p>
            <Button className="mt-4 w-full" onClick={() => setSuccess(null)}>
              Done
            </Button>
          </Card>
        </div>
      )}
    </div>
  );
}

function StudentDocRow({
  doc,
  perms,
  onUpload,
  onView,
  onReplace,
}: {
  doc: StudentDocument;
  perms: { view: boolean; upload: boolean; replace: boolean; delete: boolean; download: boolean };
  onUpload: () => void;
  onView: () => void;
  onReplace: () => void;
}) {
  const overdue = isOverdue(doc.dueDate, doc.status);
  const submitted = isSubmitted(doc.status);
  return (
    <Card className="p-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-medium">
            {doc.universityName ? `${doc.type} — ${doc.universityName}` : doc.type}
          </p>
          {doc.universityName && <p className="text-micro text-muted-foreground">{doc.course}</p>}
          {doc.studentInstruction && (
            <p className="mt-1 text-micro text-muted-foreground">
              <span className="font-medium text-foreground">Instructions. </span>
              {doc.studentInstruction}
            </p>
          )}
          {doc.replacementRequested && doc.replacementMessage && (
            <p className="mt-1 text-micro text-warning">{doc.replacementMessage}</p>
          )}
          {doc.dueDate && (
            <p
              className={cn(
                "mt-1 text-micro",
                overdue ? "font-medium text-destructive" : "text-muted-foreground",
              )}
            >
              {overdue ? "Overdue" : `Due by: ${formatShortDate(doc.dueDate)}`}
            </p>
          )}
        </div>
        {submitted ? (
          <span className="text-micro font-medium text-success">✓ Submitted</span>
        ) : (
          <DocumentStatusBadge status={doc.status} />
        )}
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {!submitted && perms.upload && (
          <Button size="sm" onClick={onUpload}>
            <Upload className="size-4" /> Upload
          </Button>
        )}
        {submitted && perms.view && (
          <Button size="sm" variant="outline" onClick={onView}>
            View
          </Button>
        )}
        {submitted && perms.replace && (
          <Button size="sm" variant="outline" onClick={onReplace}>
            Replace
          </Button>
        )}
        {(doc.status === "rejected" || doc.replacementRequested) && perms.upload && submitted && (
          <Button size="sm" onClick={onUpload}>
            Upload replacement
          </Button>
        )}
      </div>
    </Card>
  );
}

function GateShell({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-6 py-12">
      <Logo />
      <p className="mt-8 text-micro font-medium uppercase tracking-[0.16em] text-muted-foreground">
        Student Document Portal
      </p>
      <div className="mt-4">{children}</div>
    </main>
  );
}
