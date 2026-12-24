import { apiRequest, ApiError } from "@/lib/api-client";
import type { DocumentCategory, DocumentStatus, StudentDocument } from "@/lib/types";
import { MASTER_DOCUMENT_CHECKLIST } from "@/lib/documents";
import { toast } from "sonner";

export interface BackendDocumentRow {
  id: string;
  student_id: string;
  student_name?: string | null;
  student_application_id?: string | null;
  student_country?: string | null;
  category?: string;
  document_type?: string;
  title?: string;
  status?: string;
  current_version?: number;
  file_name?: string | null;
  mime_type?: string | null;
  size_bytes?: number | null;
  has_file?: boolean;
  uploaded_by?: string | null;
  created_at?: string;
  updated_at?: string;
}

const RAW_API_BASE_URL =
  (typeof import.meta !== "undefined" &&
    (import.meta as { env?: Record<string, string> }).env?.VITE_API_BASE_URL) ||
  "/api/v1";

function resolveBaseUrl(): string {
  if (
    typeof window !== "undefined" &&
    /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/api\/v1$/i.test(RAW_API_BASE_URL)
  ) {
    return "/api/v1";
  }
  return RAW_API_BASE_URL;
}

function mapStatus(s?: string): DocumentStatus {
  switch ((s || "").toLowerCase()) {
    case "verified":
      return "verified";
    case "rejected":
      return "rejected";
    case "under review":
    case "under_review":
      return "under_review";
    case "expired":
      return "expired";
    case "uploaded":
      return "uploaded";
    case "pending":
    default:
      return "uploaded";
  }
}

function formatBytes(bytes?: number | null): string | undefined {
  if (!bytes || bytes <= 0) return undefined;
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

const VALID_CATEGORIES = new Set<string>([
  "Academic",
  "Identity",
  "Language",
  "Application",
  "University",
  "Visa",
  "Financial",
  "Other",
]);

function normalizeCategory(cat?: string): DocumentCategory {
  if (cat && VALID_CATEGORIES.has(cat)) return cat as DocumentCategory;
  return "Other";
}

export function mapBackendDocToStudentDocument(
  row: BackendDocumentRow,
  localStudentId?: string,
): StudentDocument {
  const title = row.title || row.document_type || "Document";
  const checklistItem = MASTER_DOCUMENT_CHECKLIST.find(
    (item) => item.name.trim().toLowerCase() === title.trim().toLowerCase(),
  );
  const now = new Date().toISOString();
  return {
    id: row.id,
    backendId: row.id,
    hasFile: row.has_file ?? Boolean(row.file_name),
    studentId: localStudentId || row.student_application_id || row.student_id,
    studentName: row.student_name ?? undefined,
    studentApplicationId: row.student_application_id ?? row.student_id,
    studentCountry: row.student_country ?? undefined,
    name: title,
    type: title,
    category: normalizeCategory(row.category || checklistItem?.category),
    fileName: row.file_name ?? undefined,
    fileType: row.mime_type ?? undefined,
    fileSize: formatBytes(row.size_bytes),
    status: mapStatus(row.status),
    uploadedBy: row.uploaded_by || "Student",
    uploadedByRole: (row.uploaded_by || "").toLowerCase() === "staff" ? "employee" : "student",
    uploadedAt: row.created_at || now,
    updatedAt: row.updated_at || row.created_at || now,
    required: checklistItem ? checklistItem.required : false,
    priority: checklistItem?.required ? "high" : "normal",
    version: row.current_version ?? 1,
  };
}

export async function fetchBackendDocuments(studentBackendId?: string): Promise<BackendDocumentRow[]> {
  const qs = studentBackendId ? `?student_id=${encodeURIComponent(studentBackendId)}` : "";
  return apiRequest<BackendDocumentRow[]>(`/documents${qs}`);
}

export async function fetchDocumentFileBlob(
  documentId: string,
  download = false,
): Promise<{ blob: Blob; url: string; mimeType: string }> {
  const qs = download ? "?download=1" : "";
  const url = `${resolveBaseUrl()}/documents/${encodeURIComponent(documentId)}/file${qs}`;
  const res = await fetch(url, { credentials: "include" });
  if (!res.ok) {
    let detail = "";
    try {
      const body = (await res.json()) as { detail?: string };
      detail = body.detail || "";
    } catch {
      // non-JSON
    }
    if (res.status === 404 && /endpoint not found/i.test(detail)) {
      throw new ApiError(
        404,
        "Document file endpoint is not deployed on the backend yet. Please redeploy the Render backend.",
      );
    }
    throw new ApiError(res.status, detail || `Unable to load document (HTTP ${res.status}).`);
  }
  const contentType = res.headers.get("content-type") || "";
  if (contentType.toLowerCase().includes("application/json")) {
    throw new ApiError(500, "Server returned an unexpected response instead of the document file.");
  }
  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  return { blob, url: objectUrl, mimeType: blob.type || contentType };
}

export async function downloadBackendDocument(documentId: string, fileName?: string): Promise<boolean> {
  try {
    const { url } = await fetchDocumentFileBlob(documentId, true);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName || "document";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  } catch (err) {
    toast.error(err instanceof Error ? err.message : "Failed to download document.");
    return false;
  }
}

export async function verifyBackendDocument(
  documentId: string,
  decision: "Verified" | "Rejected" | "Resubmission",
  notes?: string,
) {
  return apiRequest<{ id: string; status: string }>(`/documents/${encodeURIComponent(documentId)}/verify`, {
    method: "POST",
    body: JSON.stringify({ decision, ...(notes ? { notes } : {}) }),
  });
}

export async function deleteBackendDocument(documentId: string) {
  return apiRequest<{ id: string; deleted: boolean; deleted_files?: number }>(
    `/documents/${encodeURIComponent(documentId)}`,
    { method: "DELETE" },
  );
}
