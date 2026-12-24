import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Download, Eye, ExternalLink, FileText, Loader2, RefreshCw, Upload, X } from "lucide-react";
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

interface RemotePortalDoc {
  id: string;
  title: string;
  category: string;
  document_type: string;
  status: string;
  current_version?: number;
  file_name?: string | null;
  mime_type?: string | null;
  size_bytes?: number | null;
  updated_at?: string | null;
}

const API_BASE_FOR_PORTAL =
  (typeof import.meta !== "undefined" &&
    (import.meta as { env?: Record<string, string> }).env?.VITE_API_BASE_URL) ||
  "/api/v1";

function portalFileUrl(token: string, docId: string, download = false): string {
  const base =
    typeof window !== "undefined" &&
    /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/api\/v1$/i.test(API_BASE_FOR_PORTAL)
      ? "/api/v1"
      : API_BASE_FOR_PORTAL;
  const qs = download ? "?download=1" : "";
  return `${base}/documents/portal/${encodeURIComponent(token)}/files/${encodeURIComponent(docId)}${qs}`;
}

function uploadFileWithProgress(
  token: string,
  item: { name: string; category: string },
  file: File,
  onProgress: (pct: number) => void,
): Promise<{
  document_id: string;
  category: string;
  status: string;
  file_name?: string;
  mime_type?: string;
  size_bytes?: number;
  current_version?: number;
  updated_at?: string;
}> {
  const base =
    typeof window !== "undefined" &&
    /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/api\/v1$/i.test(API_BASE_FOR_PORTAL)
      ? "/api/v1"
      : API_BASE_FOR_PORTAL;
  const qs = new URLSearchParams({
    file_name: file.name,
    category: item.category,
    document_type: item.name,
    title: item.name,
  });
  const url = `${base}/documents/portal/${encodeURIComponent(token)}/upload?${qs.toString()}`;

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url, true);
    xhr.setRequestHeader("Content-Type", file.type || "application/pdf");
    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && evt.total > 0) {
        onProgress(Math.round((evt.loaded / evt.total) * 100));
      }
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(JSON.parse(xhr.responseText));
        } catch {
          reject(new Error("Invalid server response after upload."));
        }
        return;
      }
      let message = "Upload failed";
      try {
        const body = JSON.parse(xhr.responseText) as { detail?: string; message?: string };
        message = body.detail || body.message || message;
      } catch {
        // ignore JSON parse errors
      }
      reject(new Error(message));
    };
    xhr.onerror = () => reject(new Error("Network error while uploading document."));
    xhr.ontimeout = () => reject(new Error("Upload timed out. Please try again."));
    xhr.send(file);
  });
}

function remoteStatusBadgeStyle(status: string): string {
  switch (status.toLowerCase()) {
    case "verified":
      return "bg-emerald-500/15 text-emerald-700";
    case "uploaded":
      return "bg-sky-500/15 text-sky-700";
    case "under review":
      return "bg-amber-500/15 text-amber-700";
    case "rejected":
    case "resubmission":
      return "bg-destructive/15 text-destructive";
    case "expired":
      return "bg-orange-500/15 text-orange-700";
    default:
      return "bg-secondary text-muted-foreground";
  }
}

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
        scopes: string[];
        documents: RemotePortalDoc[];
      }
  >({ status: "loading" });
  const [uploadingItems, setUploadingItems] = useState<Record<string, boolean>>({});
  const [uploadProgress, setUploadProgress] = useState<Record<string, number>>({});
  const [uploadErrors, setUploadErrors] = useState<Record<string, string>>({});
  const [viewingDoc, setViewingDoc] = useState<{
    name: string;
    doc: RemotePortalDoc;
    url: string;
    downloadUrl: string;
  } | null>(null);
  const [viewerFailed, setViewerFailed] = useState(false);
  const [viewerLoading, setViewerLoading] = useState(false);
  const [viewerError, setViewerError] = useState<string | null>(null);
  const [viewerBlobUrl, setViewerBlobUrl] = useState<string | null>(null);
  const [viewerMimeType, setViewerMimeType] = useState<string>("");
  const [downloadingDoc, setDownloadingDoc] = useState(false);

  useEffect(() => {
    if (!viewingDoc) {
      setViewerBlobUrl(null);
      setViewerMimeType("");
      setViewerError(null);
      setViewerLoading(false);
      return;
    }
    let cancelled = false;
    let createdUrl: string | null = null;
    setViewerLoading(true);
    setViewerError(null);
    setViewerFailed(false);
    setViewerBlobUrl(null);

    void fetch(viewingDoc.url, { credentials: "omit" })
      .then(async (res) => {
        if (!res.ok) {
          let detail = "";
          try {
            const data = (await res.json()) as { detail?: string };
            detail = data.detail || "";
          } catch {
            // non-JSON error response
          }
          if (res.status === 404 && /endpoint not found/i.test(detail)) {
            throw new Error(
              "The backend server does not have the file download endpoint deployed yet. Please redeploy the backend service and try again.",
            );
          }
          throw new Error(detail || `Unable to load document (HTTP ${res.status}).`);
        }
        const contentType = res.headers.get("content-type") || "";
        if (contentType.toLowerCase().includes("application/json")) {
          throw new Error("The server returned an unexpected response instead of the file.");
        }
        const blob = await res.blob();
        if (cancelled) return;
        createdUrl = URL.createObjectURL(blob);
        setViewerMimeType(blob.type || contentType || viewingDoc.doc.mime_type || "");
        setViewerBlobUrl(createdUrl);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setViewerError(err instanceof Error ? err.message : "Unable to load document file.");
      })
      .finally(() => {
        if (!cancelled) setViewerLoading(false);
      });

    return () => {
      cancelled = true;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [viewingDoc]);

  const handleDownloadViewedDoc = async () => {
    if (!viewingDoc || downloadingDoc) return;
    const fileName = viewingDoc.doc.file_name || viewingDoc.name || "document";
    if (viewerBlobUrl) {
      const a = document.createElement("a");
      a.href = viewerBlobUrl;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      return;
    }
    setDownloadingDoc(true);
    try {
      const res = await fetch(viewingDoc.downloadUrl, { credentials: "omit" });
      if (!res.ok) {
        let detail = "";
        try {
          const data = (await res.json()) as { detail?: string };
          detail = data.detail || "";
        } catch {
          // ignore
        }
        if (res.status === 404 && /endpoint not found/i.test(detail)) {
          throw new Error(
            "File download endpoint is not deployed on the backend yet. Please redeploy the backend service.",
          );
        }
        throw new Error(detail || `Download failed (HTTP ${res.status}).`);
      }
      const contentType = res.headers.get("content-type") || "";
      if (contentType.toLowerCase().includes("application/json")) {
        throw new Error("The server returned an error instead of a downloadable file.");
      }
      const blob = await res.blob();
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = objUrl;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(objUrl), 1000);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to download document.");
    } finally {
      setDownloadingDoc(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    setRemoteState({ status: "loading" });
    void apiRequest<{
      student: { first_name: string; last_name?: string; intake: string };
      documents: RemotePortalDoc[];
      allowed_categories: string[];
      scopes?: string[];
      expires_at: string | null;
    }>(`/documents/portal/${encodeURIComponent(token)}`, { method: "GET" }, false)
      .then((data) => {
        if (cancelled) return;
        setRemoteState({
          status: "ready",
          studentName:
            [data.student.first_name, data.student.last_name]
              .filter((part) => typeof part === "string" && part.trim().length > 0 && part !== "undefined")
              .join(" ")
              .trim() || "Student",
          intake: data.student.intake || "",
          expiresAt: data.expires_at || "",
          allowedCategories: data.allowed_categories ?? [],
          scopes: data.scopes ?? ["documents:read", "documents:upload"],
          documents: data.documents ?? [],
        });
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
      const canUpload = remoteState.scopes.includes("documents:upload");
      const canRead = remoteState.scopes.includes("documents:read");
      const allowedCats = new Set(remoteState.allowedCategories);

      const matchDoc = (itemName: string): RemotePortalDoc | undefined =>
        remoteState.documents.find(
          (d) =>
            (d.title || "").trim().toLowerCase() === itemName.trim().toLowerCase() ||
            (d.document_type || "").trim().toLowerCase() === itemName.trim().toLowerCase(),
        );

      const requiredItems = MASTER_DOCUMENT_CHECKLIST.filter((i) => i.required);
      const optionalItems = MASTER_DOCUMENT_CHECKLIST.filter((i) => !i.required);
      const requiredUploadedCount = requiredItems.filter((i) => Boolean(matchDoc(i.name))).length;
      const requiredTotal = requiredItems.length;
      const pct = requiredTotal ? Math.round((requiredUploadedCount / requiredTotal) * 100) : 0;

      const verifiedCount = remoteState.documents.filter(
        (d) => d.status.toLowerCase() === "verified",
      ).length;
      const underReviewCount = remoteState.documents.filter(
        (d) => d.status.toLowerCase() === "under review",
      ).length;
      const rejectedCount = remoteState.documents.filter(
        (d) => d.status.toLowerCase() === "rejected" || d.status.toLowerCase() === "resubmission",
      ).length;

      async function uploadChecklistItem(item: { name: string; category: string }, file: File) {
        setUploadingItems((prev) => ({ ...prev, [item.name]: true }));
        setUploadProgress((prev) => ({ ...prev, [item.name]: 0 }));
        setUploadErrors((prev) => {
          const next = { ...prev };
          delete next[item.name];
          return next;
        });
        try {
          const uploaded = await uploadFileWithProgress(token, item, file, (percent) => {
            setUploadProgress((prev) => ({ ...prev, [item.name]: percent }));
          });
          toast.success(`${item.name} uploaded successfully`);
          setRemoteState((prev) => {
            if (prev.status !== "ready") return prev;
            const updatedDoc: RemotePortalDoc = {
              id: uploaded.document_id,
              title: item.name,
              category: item.category,
              document_type: item.name,
              status: uploaded.status || "Uploaded",
              current_version: uploaded.current_version ?? 1,
              file_name: uploaded.file_name ?? file.name,
              mime_type: uploaded.mime_type ?? (file.type || "application/pdf"),
              size_bytes: uploaded.size_bytes ?? file.size,
              updated_at: uploaded.updated_at ?? new Date().toISOString(),
            };
            const others = prev.documents.filter(
              (d) =>
                d.id !== uploaded.document_id &&
                (d.title || "").trim().toLowerCase() !== item.name.trim().toLowerCase(),
            );
            return { ...prev, documents: [updatedDoc, ...others] };
          });
        } catch (err: unknown) {
          const msg =
            err instanceof Error ? err.message : "Network error while uploading document.";
          setUploadErrors((prev) => ({ ...prev, [item.name]: msg }));
          toast.error(`${item.name}: ${msg}`);
        } finally {
          setUploadingItems((prev) => {
            const next = { ...prev };
            delete next[item.name];
            return next;
          });
          setUploadProgress((prev) => {
            const next = { ...prev };
            delete next[item.name];
            return next;
          });
        }
      }

      const groupByCat = (items: typeof MASTER_DOCUMENT_CHECKLIST) => {
        const groups = new Map<string, typeof MASTER_DOCUMENT_CHECKLIST>();
        for (const item of items) {
          const list = groups.get(item.category) ?? [];
          list.push(item);
          groups.set(item.category, list);
        }
        return [...groups.entries()];
      };

      const renderChecklistRow = (item: (typeof MASTER_DOCUMENT_CHECKLIST)[number]) => {
        const matched = matchDoc(item.name);
        const isItemUploading = Boolean(uploadingItems[item.name]);
        const progressPct = uploadProgress[item.name] ?? 0;
        const rowError = uploadErrors[item.name];
        const categoryPermitted = allowedCats.size === 0 || allowedCats.has(item.category);
        const allowRowUpload = canUpload && categoryPermitted;
        const statusText = isItemUploading
          ? "Uploading"
          : matched
            ? matched.status || "Uploaded"
            : "Pending";
        const fileViewUrl = matched ? portalFileUrl(token, matched.id, false) : "";
        const fileDownloadUrl = matched ? portalFileUrl(token, matched.id, true) : "";

        return (
          <Card key={item.name} className="flex flex-col gap-3 p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <p className="text-sm font-semibold leading-snug">{item.name}</p>
                {matched && (
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                    {matched.file_name && (
                      <span className="inline-flex items-center gap-1 truncate max-w-[240px]">
                        <FileText className="size-3 shrink-0" />
                        <span className="truncate">{matched.file_name}</span>
                      </span>
                    )}
                    {matched.current_version && matched.current_version > 1 && (
                      <span className="rounded bg-secondary px-1.5 py-0.5 font-mono text-[10px]">
                        v{matched.current_version}
                      </span>
                    )}
                    {matched.updated_at && formatShortDate(matched.updated_at) && (
                      <span>{formatShortDate(matched.updated_at)}</span>
                    )}
                  </p>
                )}
              </div>
              <span
                className={cn(
                  "shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium",
                  isItemUploading
                    ? "bg-primary/10 text-primary"
                    : remoteStatusBadgeStyle(statusText),
                )}
              >
                {isItemUploading
                  ? `Uploading${progressPct > 0 ? ` ${progressPct}%` : "…"}`
                  : matched
                    ? statusText
                    : "Pending"}
              </span>
            </div>

            {isItemUploading && (
              <Progress value={Math.max(5, progressPct)} className="h-1.5" />
            )}

            {rowError && (
              <p className="text-xs text-destructive" role="alert">
                {rowError}
              </p>
            )}

            <div className="flex w-full flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                {allowRowUpload && (
                  <label
                    aria-busy={isItemUploading}
                    className={cn(
                      "inline-flex w-fit items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium",
                      matched && !rowError
                        ? "border border-border bg-background text-foreground"
                        : "bg-primary text-primary-foreground",
                      isItemUploading
                        ? "cursor-not-allowed opacity-70"
                        : "cursor-pointer hover:opacity-90",
                    )}
                  >
                    {isItemUploading ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : rowError ? (
                      <RefreshCw className="size-3.5" />
                    ) : (
                      <Upload className="size-3.5" />
                    )}
                    {isItemUploading
                      ? "Uploading..."
                      : rowError
                        ? "Retry Upload"
                        : matched
                          ? "Replace Document"
                          : "Upload Document"}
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
                )}
                {!categoryPermitted && (
                  <span className="text-xs text-muted-foreground">
                    Upload restricted for this link
                  </span>
                )}
              </div>

              {matched && canRead && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="ml-auto h-8 text-xs"
                  onClick={() => {
                    setViewerFailed(false);
                    setViewingDoc({
                      name: item.name,
                      doc: matched,
                      url: fileViewUrl,
                      downloadUrl: fileDownloadUrl,
                    });
                  }}
                >
                  <Eye className="mr-1.5 size-3.5" />
                  View Document
                </Button>
              )}
            </div>
          </Card>
        );
      };

      return (
        <div className="min-h-dvh bg-background">
          <header className="border-b bg-card">
            <div className="mx-auto flex max-w-2xl items-start justify-between gap-4 px-4 py-5">
              <div className="min-w-0">
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                  Abroad Aspirants
                </p>
                <p className="text-sm font-semibold">Student Document Portal</p>
                <h1 className="mt-2 truncate text-lg font-bold">{remoteState.studentName}</h1>
                <p className="text-xs text-muted-foreground">
                  {remoteState.intake ? `Intake: ${remoteState.intake}` : "Secure Upload Portal"}
                  {remoteState.expiresAt && formatShortDate(remoteState.expiresAt)
                    ? ` · Expires ${formatShortDate(remoteState.expiresAt)}`
                    : ""}
                </p>
              </div>
              <Logo compact />
            </div>
          </header>

          <main className="mx-auto flex max-w-2xl flex-col gap-6 px-4 py-6">
            <section className="space-y-2">
              <h2 className="text-lg font-semibold">Complete your document submission</h2>
              <p className="text-sm text-muted-foreground">
                Upload clear scans in <strong>PDF, JPG, JPEG, or PNG</strong> format. Each document
                uploads independently — only the file you select will show progress.
              </p>
              <Progress value={pct} className="mt-3 h-2" />
              <p className="text-xs tabular-nums text-muted-foreground">
                {requiredUploadedCount} / {requiredTotal} required documents submitted ·{" "}
                {Math.max(0, requiredTotal - requiredUploadedCount)} remaining
              </p>
            </section>

            <Card className="grid grid-cols-2 gap-4 p-4 sm:grid-cols-4">
              <div>
                <p className="text-xs text-muted-foreground">Completion</p>
                <p className="text-lg font-bold tabular-nums">{pct}%</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Verified</p>
                <p className="text-lg font-bold tabular-nums text-emerald-700">{verifiedCount}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Under Review</p>
                <p className="text-lg font-bold tabular-nums text-amber-700">{underReviewCount}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Needs Action</p>
                <p className="text-lg font-bold tabular-nums text-destructive">{rejectedCount}</p>
              </div>
            </Card>

            <section className="space-y-4">
              <h3 className="text-sm font-semibold">
                Required documents ({requiredUploadedCount}/{requiredTotal})
              </h3>
              {groupByCat(requiredItems).map(([category, items]) => (
                <div key={`req-${category}`} className="space-y-2">
                  <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                    {category}
                  </p>
                  <div className="grid gap-2.5">{items.map(renderChecklistRow)}</div>
                </div>
              ))}
            </section>

            {optionalItems.length > 0 && (
              <section className="space-y-4">
                <h3 className="text-sm font-semibold">Optional documents</h3>
                {groupByCat(optionalItems).map(([category, items]) => (
                  <div key={`opt-${category}`} className="space-y-2">
                    <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                      {category}
                    </p>
                    <div className="grid gap-2.5">{items.map(renderChecklistRow)}</div>
                  </div>
                ))}
              </section>
            )}

            <p className="pb-8 text-center text-xs text-muted-foreground">
              Need help? Contact your counselor. All files are encrypted and accessible only to
              authorized staff.
            </p>
          </main>

          {viewingDoc && (
            <div
              className="fixed inset-0 z-50 flex flex-col bg-background/95 p-4 backdrop-blur-sm"
              role="dialog"
              aria-modal="true"
              aria-label={`View ${viewingDoc.name}`}
            >
              <div className="mx-auto flex w-full max-w-4xl items-center justify-between gap-3 border-b pb-3">
                <div className="min-w-0">
                  <h2 className="truncate text-sm font-semibold sm:text-base">{viewingDoc.name}</h2>
                  {viewingDoc.doc.file_name && (
                    <p className="truncate text-xs text-muted-foreground">
                      {viewingDoc.doc.file_name}
                      {viewingDoc.doc.current_version && viewingDoc.doc.current_version > 1
                        ? ` · v${viewingDoc.doc.current_version}`
                        : ""}
                    </p>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-8 text-xs"
                    disabled={downloadingDoc || (!viewerBlobUrl && Boolean(viewerError))}
                    onClick={() => void handleDownloadViewedDoc()}
                  >
                    {downloadingDoc ? (
                      <Loader2 className="mr-1.5 size-3.5 animate-spin" />
                    ) : (
                      <Download className="mr-1.5 size-3.5" />
                    )}
                    Download
                  </Button>
                  {viewerBlobUrl && (
                    <Button asChild size="sm" variant="outline" className="hidden h-8 text-xs sm:inline-flex">
                      <a href={viewerBlobUrl} target="_blank" rel="noopener noreferrer">
                        <ExternalLink className="mr-1.5 size-3.5" />
                        Open
                      </a>
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-8 w-8 p-0"
                    onClick={() => setViewingDoc(null)}
                    aria-label="Close document preview"
                  >
                    <X className="size-4" />
                  </Button>
                </div>
              </div>

              <div className="mx-auto mt-4 flex w-full max-w-4xl flex-1 items-center justify-center overflow-hidden rounded-lg border bg-card">
                {viewerLoading ? (
                  <div className="flex flex-col items-center gap-2 p-6 text-center text-sm text-muted-foreground">
                    <Loader2 className="size-5 animate-spin text-primary" />
                    <span>Loading document…</span>
                  </div>
                ) : viewerError ? (
                  <div className="max-w-md p-6 text-center">
                    <p className="text-sm font-medium text-destructive">Unable to open document</p>
                    <p className="mt-1.5 text-xs text-muted-foreground">{viewerError}</p>
                  </div>
                ) : viewerFailed || !viewerBlobUrl ? (
                  <div className="p-6 text-center">
                    <p className="text-sm font-medium">Preview unavailable in this browser.</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      You can still download the document securely below.
                    </p>
                    <Button
                      type="button"
                      size="sm"
                      className="mt-4"
                      disabled={downloadingDoc}
                      onClick={() => void handleDownloadViewedDoc()}
                    >
                      <Download className="mr-1.5 size-3.5" />
                      Download document
                    </Button>
                  </div>
                ) : (viewerMimeType || viewingDoc.doc.mime_type || "").startsWith("image/") ||
                  /\.(jpe?g|png)$/i.test(viewingDoc.doc.file_name || "") ? (
                  <img
                    src={viewerBlobUrl}
                    alt={viewingDoc.name}
                    className="max-h-full max-w-full object-contain p-2"
                    onError={() => setViewerFailed(true)}
                  />
                ) : (viewerMimeType || viewingDoc.doc.mime_type || "").includes("pdf") ||
                  /\.pdf$/i.test(viewingDoc.doc.file_name || "") ? (
                  <iframe
                    src={viewerBlobUrl}
                    title={viewingDoc.name}
                    className="h-full w-full"
                    onError={() => setViewerFailed(true)}
                  />
                ) : (
                  <div className="p-6 text-center">
                    <p className="text-sm font-medium">
                      Inline preview is not supported for this file type.
                    </p>
                    <Button
                      type="button"
                      size="sm"
                      className="mt-4"
                      disabled={downloadingDoc}
                      onClick={() => void handleDownloadViewedDoc()}
                    >
                      <Download className="mr-1.5 size-3.5" />
                      Download document
                    </Button>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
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
