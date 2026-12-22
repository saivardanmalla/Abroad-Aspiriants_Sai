import { toast } from "sonner";
import { ApiError, apiRequest } from "@/lib/api-client";
import { STUDENTS_QUERY_KEY, queryClient } from "@/lib/query-client";
import type { Student } from "@/lib/types";

interface BackendStudentRow {
  id: string;
  student_code: string;
  first_name: string;
  last_name: string;
  email: string;
  phone: string;
  intake: string;
  intake_status?: string;
  original_intake?: string | null;
  deferred_from_intake?: string | null;
  next_preferred_intake?: string | null;
  deferral_date?: string | null;
  deferral_reason?: string | null;
  visa_status?: string | null;
  notes?: string | null;
  extra_metadata?: Record<string, unknown> | null;
  created_at?: string;
  updated_at?: string;
}

function isBrowser(): boolean {
  return typeof window !== "undefined";
}

function splitName(fullName: string): { first_name: string; last_name: string } {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { first_name: "Student", last_name: "-" };
  if (parts.length === 1) return { first_name: parts[0]!, last_name: "-" };
  return { first_name: parts[0]!, last_name: parts.slice(1).join(" ") };
}

function toSafeMetadata(student: Student): Record<string, unknown> {
  const {
    uniAssistFiles,
    gmailPassword: _gp,
    apsPassword: _ap,
    uniAssistPassword: _up,
    ...rest
  } = student;
  return {
    ...rest,
    uiId: student.id,
    uniAssistFiles: uniAssistFiles?.map((f) => ({
      id: f.id,
      name: f.name,
      mime: f.mime,
      size: f.size,
    })),
  };
}

function rowToStudent(row: BackendStudentRow): Student {
  const meta = (row.extra_metadata ?? {}) as Partial<Student> & { uiId?: string };
  const fullName = `${row.first_name} ${row.last_name === "-" ? "" : row.last_name}`.trim();
  const now = new Date().toISOString();
  return {
    country: "USA",
    branch: "CSE",
    college: "",
    employeeId: "EMP_001",
    status: "Added newly",
    paymentStatus: "Pending",
    phone2: "",
    cgpa: 0,
    germanLanguage: "None",
    gmailId: "",
    gmailPassword: "",
    recoveryNumber: "",
    device: "",
    twoStep: false,
    totalFee: 0,
    paidAmount: 0,
    discount: 0,
    leadType: "Direct",
    avatarHue: 215,
    ...meta,
    id: meta.uiId || row.student_code,
    backendId: row.id,
    name: meta.name || fullName || row.student_code,
    email: row.email || meta.email || "",
    phone1: row.phone || meta.phone1 || "",
    intake: row.intake || meta.intake || "Oct 2026",
    intakeStatus:
      (row.intake_status as Student["intakeStatus"]) ||
      meta.intakeStatus ||
      "Current Intake Student",
    originalIntake: row.original_intake || meta.originalIntake || row.intake,
    deferredFromIntake: row.deferred_from_intake || meta.deferredFromIntake,
    nextPreferredIntake: row.next_preferred_intake || meta.nextPreferredIntake,
    deferralDate: row.deferral_date || meta.deferralDate,
    deferralReason: row.deferral_reason || meta.deferralReason,
    notes: row.notes ?? meta.notes ?? "",
    createdAt: row.created_at || meta.createdAt || now,
    updatedAt: row.updated_at || meta.updatedAt || now,
  };
}

export async function fetchBackendStudents(): Promise<Student[]> {
  if (!isBrowser()) return [];
  const pageSize = 200;
  let offset = 0;
  const all: BackendStudentRow[] = [];
  for (let page = 0; page < 50; page++) {
    const data = await apiRequest<{ items?: BackendStudentRow[]; total?: number }>(
      `/students?limit=${pageSize}&offset=${offset}`,
    );
    const items = data.items ?? [];
    all.push(...items);
    if (items.length < pageSize || (typeof data.total === "number" && all.length >= data.total)) {
      break;
    }
    offset += pageSize;
  }
  return all.map(rowToStudent);
}

export function syncCreateStudent(student: Student, onCreated: (backendId: string) => void): void {
  if (!isBrowser() || !student.email.trim()) return;
  const { first_name, last_name } = splitName(student.name);
  const phone = student.phone1.trim().length >= 5 ? student.phone1.trim() : "0000000000";
  void apiRequest<BackendStudentRow>("/students", {
    method: "POST",
    body: JSON.stringify({
      first_name,
      last_name,
      email: student.email.trim(),
      phone,
      intake: student.intake,
      notes: student.notes,
      extra_metadata: toSafeMetadata(student),
    }),
  })
    .then((created) => {
      if (created?.id) onCreated(created.id);
      void queryClient.invalidateQueries({ queryKey: STUDENTS_QUERY_KEY });
    })
    .catch((err: unknown) => {
      const msg = err instanceof Error ? err.message : "Failed to save student to backend";
      toast.error(`Student sync failed: ${msg}`);
    });
}

export function syncUpdateStudent(student: Student | undefined): void {
  if (!isBrowser() || !student?.backendId) return;
  const { first_name, last_name } = splitName(student.name);
  const phone = student.phone1.trim().length >= 5 ? student.phone1.trim() : undefined;
  void apiRequest(`/students/${student.backendId}`, {
    method: "PATCH",
    body: JSON.stringify({
      first_name,
      last_name,
      ...(student.email.trim() ? { email: student.email.trim() } : {}),
      ...(phone ? { phone } : {}),
      intake: student.intake,
      intake_status: student.intakeStatus,
      visa_status: student.status,
      notes: student.notes ?? null,
      extra_metadata: toSafeMetadata(student),
    }),
  }).catch((err: unknown) => {
    const msg = err instanceof Error ? err.message : "Failed to update student";
    toast.error(`Student update sync failed: ${msg}`);
  });
}

export function syncDeferStudent(
  student: Student | undefined,
  input: {
    nextPreferredIntake: string;
    deferralDate: string;
    deferralReason?: string;
  },
): void {
  if (!isBrowser() || !student?.backendId) return;
  void apiRequest(`/students/${student.backendId}/defer`, {
    method: "POST",
    body: JSON.stringify({
      next_preferred_intake: input.nextPreferredIntake,
      deferral_date: input.deferralDate,
      deferral_reason: input.deferralReason,
    }),
  }).catch((err: unknown) => {
    const msg = err instanceof Error ? err.message : "Failed to update student";
    toast.error(`Student update sync failed: ${msg}`);
  });
}

export async function syncDeleteStudent(backendId: string | undefined): Promise<void> {
  if (!isBrowser() || !backendId) return;
  try {
    await apiRequest(`/students/${backendId}`, {
      method: "DELETE",
    });
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) {
      // Already deleted directly in MongoDB Atlas
      return;
    }
    throw err;
  }
}

export function syncArchiveStudent(backendId: string | undefined): void {
  void syncDeleteStudent(backendId).catch(() => undefined);
}

export async function syncBulkDeleteStudents(backendIds: string[]): Promise<void> {
  if (!isBrowser() || backendIds.length === 0) return;
  await apiRequest<{ deleted_count: number; deleted_ids: string[] }>("/students/bulk-delete", {
    method: "POST",
    body: JSON.stringify({ ids: backendIds }),
  });
}

export function syncCreateLead(input: {
  name: string;
  email?: string;
  phone: string;
  country?: string;
  source?: string;
  notes?: string;
}): void {
  if (!isBrowser()) return;
  void apiRequest("/leads", {
    method: "POST",
    body: JSON.stringify({
      full_name: input.name,
      email: input.email || undefined,
      phone: input.phone,
      target_country: input.country || "Germany",
      source: input.source || "Website",
      notes: input.notes || undefined,
    }),
  }).catch((err: unknown) => {
    const msg = err instanceof Error ? err.message : "Failed to save lead to database";
    toast.error(`Lead sync failed: ${msg}`);
  });
}

export function syncCreateUniversity(input: {
  name: string;
  country: string;
  city?: string;
}): void {
  if (!isBrowser()) return;
  void apiRequest("/universities", {
    method: "POST",
    body: JSON.stringify({
      name: input.name,
      country: input.country,
      city: input.city || undefined,
    }),
  }).catch((err: unknown) => {
    const msg = err instanceof Error ? err.message : "Failed to save university to database";
    toast.error(`University sync failed: ${msg}`);
  });
}

export async function createBackendPortalToken(input: {
  studentBackendId: string;
  expiresInHours?: number;
}): Promise<{ token_id: string; portal_token: string; expires_at: string } | null> {
  if (!isBrowser() || !input.studentBackendId) return null;
  try {
    return await apiRequest<{ token_id: string; portal_token: string; expires_at: string }>(
      "/documents/portal-tokens",
      {
        method: "POST",
        body: JSON.stringify({
          student_id: input.studentBackendId,
          expires_in_hours: input.expiresInHours ?? 72,
          allowed_categories: [
            "Academic",
            "Identity",
            "Language",
            "Financial",
            "Visa",
            "German Specific",
            "Admission",
            "Other",
          ],
          scopes: ["documents:read", "documents:upload"],
          max_uploads: 25,
        }),
      },
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to create portal link";
    toast.error(`Portal link sync failed: ${msg}`);
    return null;
  }
}

export function revokeBackendPortalToken(tokenId: string | undefined): void {
  if (!isBrowser() || !tokenId) return;
  void apiRequest(`/documents/portal-tokens/${tokenId}/revoke`, {
    method: "POST",
  }).catch(() => undefined);
}
