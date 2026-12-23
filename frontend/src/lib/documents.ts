import type {
  Country,
  DocumentCategory,
  DocumentPriority,
  DocumentReceiptStatus,
  DocumentStatus,
  DocumentSubmissionStatus,
  Student,
  StudentDocument,
  StudentDocumentPortal,
} from "./types.ts";
import { previewPathPrefix } from "./preview-path-prefix.ts";

export {
  DOCUMENT_CATEGORIES,
  DOCUMENT_SUBMISSION_STATUSES,
  DOCUMENT_RECEIPT_STATUSES,
} from "./types.ts";
export type { DocumentSubmissionStatus, DocumentReceiptStatus } from "./types.ts";

export interface MasterChecklistItem {
  id: string;
  name: string;
  category: DocumentCategory;
  required: boolean;
  instruction?: string;
}

export const MASTER_DOCUMENT_CHECKLIST: MasterChecklistItem[] = [
  {
    id: "DOC_10TH_CERT",
    name: "10th Original Certificate",
    category: "Academic",
    required: true,
  },
  {
    id: "DOC_12TH_CERT",
    name: "12th Original Certificate",
    category: "Academic",
    required: true,
  },
  {
    id: "DOC_BACHELOR_TRANSCRIPTS",
    name: "Bachelor’s Transcripts/Marksheets (Semester wise)",
    category: "Academic",
    required: true,
  },
  {
    id: "DOC_BACHELOR_CMM",
    name: "Bachelor’s CMM (Consolidated Mark Memo/Overall Transcript)",
    category: "Academic",
    required: true,
  },
  {
    id: "DOC_BACHELOR_PROVISIONAL",
    name: "Bachelor’s Provisional",
    category: "Academic",
    required: true,
  },
  {
    id: "DOC_BACHELOR_OD",
    name: "Bachelor’s Original Degree (OD)",
    category: "Academic",
    required: true,
  },
  {
    id: "DOC_BACHELOR_GRADING_SYSTEM",
    name: "Bachelor’s Grading System (Grade Scale Min- max Grade points)",
    category: "Academic",
    required: true,
  },
  {
    id: "DOC_BACHELOR_THESIS",
    name: "Bachelors Project Report/Bachelor’s Thesis",
    category: "Academic",
    required: true,
  },
  {
    id: "DOC_LOR_1",
    name: "Letter of Recommendations 1",
    category: "Application",
    required: true,
  },
  {
    id: "DOC_LOR_2",
    name: "Letter of Recommendations 2",
    category: "Application",
    required: true,
  },
  {
    id: "DOC_LOR_3",
    name: "Letter of Recommendations 3",
    category: "Application",
    required: true,
  },
  {
    id: "DOC_INTERNSHIP_PUB",
    name: "Internship/Publications Certificates (if available)",
    category: "Academic",
    required: false,
  },
  {
    id: "DOC_MOI",
    name: "Medium of Instruction (MOI)",
    category: "Academic",
    required: true,
  },
  {
    id: "DOC_COURSE_MODULE_BOOK",
    name: "Course Module Book (Bachelor’s Syllabus PDF)",
    category: "Academic",
    required: true,
  },
  {
    id: "DOC_CV",
    name: "Updated CV (Preferred EUROPASSCV)",
    category: "Application",
    required: true,
  },
  {
    id: "DOC_IELTS",
    name: "IELTS",
    category: "Language",
    required: true,
  },
  {
    id: "DOC_TOEFL",
    name: "TOEFL",
    category: "Language",
    required: true,
  },
  {
    id: "DOC_GRE",
    name: "GRE",
    category: "Academic",
    required: true,
  },
  {
    id: "DOC_DMAT",
    name: "DMAT (if Available)",
    category: "Academic",
    required: false,
  },
  {
    id: "DOC_PASSPORT",
    name: "Passport both Main & Address page",
    category: "Identity",
    required: true,
    instruction:
      "Both Main (photo) and Address page must be provided. Upload clear colour copies or combined PDF.",
  },
  {
    id: "DOC_PHOTO",
    name: "Passport size photo (JPG)",
    category: "Identity",
    required: true,
  },
  {
    id: "DOC_SIGNATURE",
    name: "Signature in JPG format",
    category: "Identity",
    required: true,
  },
  {
    id: "DOC_APS_CERT",
    name: "APS Certificate",
    category: "Application",
    required: true,
  },
  {
    id: "DOC_GERMAN_CERT",
    name: "German Language Certificate (if available)",
    category: "Language",
    required: false,
  },
  {
    id: "DOC_WORK_EXP",
    name: "Work Experience letter/Offer Letter (if available)",
    category: "Application",
    required: false,
  },
  {
    id: "DOC_MASTERS_CERT",
    name: "All Master’s Certificates (If Available)",
    category: "Academic",
    required: false,
  },
];

export function mapLegacyDocTypeToMaster(type: string): string {
  const t = type.trim();
  if (t === "Passport") return "Passport both Main & Address page";
  if (t === "Photo") return "Passport size photo (JPG)";
  if (t === "Signature") return "Signature in JPG format";
  if (t === "Degree Certificate") return "Bachelor’s Original Degree (OD)";
  if (t === "Transcript") return "Bachelor’s Transcripts/Marksheets (Semester wise)";
  if (t === "Provisional Certificate") return "Bachelor’s Provisional";
  if (t === "APS Documents") return "APS Certificate";
  if (t === "German Language Certificate") return "German Language Certificate (if available)";
  if (t === "IELTS Certificate") return "IELTS";
  if (t === "TOEFL Certificate") return "TOEFL";
  if (t === "CV") return "Updated CV (Preferred EUROPASSCV)";
  if (t === "LOR") return "Letter of Recommendations 1";
  return t;
}

export const DOCUMENT_TYPE_CATALOG: Array<{
  type: string;
  category: DocumentCategory;
  requiredByDefault: boolean;
  countries?: Country[];
}> = [
    ...MASTER_DOCUMENT_CHECKLIST.map((item) => ({
      type: item.name,
      category: item.category,
      requiredByDefault: item.required,
    })),
    // Legacy aliases for backward compatibility
    { type: "Passport", category: "Identity", requiredByDefault: true },
    { type: "Photo", category: "Identity", requiredByDefault: false },
    { type: "National ID", category: "Identity", requiredByDefault: false },
    { type: "Degree Certificate", category: "Academic", requiredByDefault: true },
    { type: "Transcript", category: "Academic", requiredByDefault: true },
    { type: "Provisional Certificate", category: "Academic", requiredByDefault: false },
    { type: "Language Certificate", category: "Language", requiredByDefault: true },
    { type: "IELTS Certificate", category: "Language", requiredByDefault: false },
    { type: "TOEFL Certificate", category: "Language", requiredByDefault: false },
    { type: "German Language Certificate", category: "Language", requiredByDefault: false },
    { type: "Financial Proof", category: "Financial", requiredByDefault: false },
    { type: "Blocked Account Proof", category: "Financial", requiredByDefault: false },
    { type: "SOP", category: "Application", requiredByDefault: false },
    { type: "LOR", category: "Application", requiredByDefault: false },
    { type: "CV", category: "Application", requiredByDefault: false },
    { type: "APS Documents", category: "Application", requiredByDefault: false },
    { type: "Uni-Assist Documents", category: "Application", requiredByDefault: false },
    { type: "University Offer Letter", category: "University", requiredByDefault: false },
    { type: "Visa Application Form", category: "Visa", requiredByDefault: false },
    { type: "Other", category: "Other", requiredByDefault: false },
  ];

/** 26 Unified Document Rules for Abroad Aspirants. Same checklist for all countries. */
export const GENERIC_DOCUMENT_RULES: Array<{
  type: string;
  required: boolean;
  instruction?: string;
  priority?: DocumentPriority;
}> = MASTER_DOCUMENT_CHECKLIST.map((item) => ({
  type: item.name,
  required: item.required,
  instruction: item.instruction,
  priority: item.required ? ("normal" as DocumentPriority) : ("optional" as DocumentPriority),
}));

export const COUNTRY_DOCUMENT_RULES: Partial<
  Record<
    Country,
    Array<{ type: string; required: boolean; instruction?: string; priority?: DocumentPriority }>
  >
> = {};

export function rulesForCountry(_country?: Country) {
  return GENERIC_DOCUMENT_RULES;
}

export const REJECT_REASONS = [
  "Incorrect document",
  "Document unclear",
  "Expired document",
  "Wrong document",
  "Missing information",
  "Other",
] as const;

export const FILE_RULES = {
  allowedExtensions: [".pdf", ".jpg", ".jpeg", ".png", ".webp", ".doc", ".docx"],
  allowedMime: [
    "application/pdf",
    "image/jpeg",
    "image/png",
    "image/webp",
    "application/msword",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ],
  maxBytes: 25 * 1024 * 1024,
  maxNameLength: 120,
};

export const DEFAULT_PORTAL_PERMISSIONS = {
  view: true,
  upload: true,
  replace: true,
  delete: false,
  download: true,
};

export function catalogEntry(type: string) {
  return DOCUMENT_TYPE_CATALOG.find((d) => d.type === type);
}

export function categoryForType(type: string): DocumentCategory {
  return catalogEntry(type)?.category ?? "Other";
}

export function isSubmitted(status: DocumentStatus) {
  return status === "uploaded" || status === "under_review" || status === "verified";
}

export function documentStats(docs: StudentDocument[]) {
  const required = docs.filter((d) => d.required);
  const complete = required.filter((d) => isSubmitted(d.status)).length;
  const remaining = Math.max(0, required.length - complete);
  return {
    total: docs.length,
    requiredTotal: required.length,
    complete,
    remaining,
    percent: required.length ? Math.round((complete / required.length) * 100) : 100,
    uploaded: docs.filter((d) => isSubmitted(d.status)).length,
    pending: docs.filter((d) => d.status === "pending").length,
    underReview: docs.filter((d) => d.status === "under_review").length,
    verified: docs.filter((d) => d.status === "verified").length,
    rejected: docs.filter((d) => d.status === "rejected").length,
    expired: docs.filter((d) => d.status === "expired").length,
    studentUploads: docs.filter((d) => d.uploadedByRole === "student").length,
  };
}

export interface DocumentSubmissionSummary {
  status: DocumentSubmissionStatus;
  totalRequired: number;
  receivedRequired: number;
  verifiedRequired: number;
  underReviewRequired: number;
  actionRequiredCount: number;
  remainingRequired: number;
  percentage: number;
}

export function calculateDocumentSubmissionStatus(
  docs: StudentDocument[],
): DocumentSubmissionSummary {
  // Only evaluate documents marked as required (optional documents must not prevent required-document completion)
  const required = docs.filter((d) => d.required);

  if (required.length === 0) {
    return {
      status: "No Requirements Configured",
      totalRequired: 0,
      receivedRequired: 0,
      verifiedRequired: 0,
      underReviewRequired: 0,
      actionRequiredCount: 0,
      remainingRequired: 0,
      percentage: 0,
    };
  }

  const totalRequired = required.length;
  const receivedRequired = required.filter((d) => isSubmitted(d.status)).length;
  const verifiedRequired = required.filter((d) => d.status === "verified").length;
  const underReviewRequired = required.filter(
    (d) => d.status === "under_review" || d.status === "uploaded",
  ).length;
  const actionRequiredCount = required.filter(
    (d) => d.status === "rejected" || d.status === "expired" || Boolean(d.replacementRequested),
  ).length;
  const remainingRequired = Math.max(0, totalRequired - receivedRequired);
  const percentage = Math.round((receivedRequired / totalRequired) * 100);

  let status: DocumentSubmissionStatus;

  // Precedence rules:
  // 1. If any required document has been rejected, expired, or needs replacement, prioritize Action Required.
  if (actionRequiredCount > 0) {
    status = "Action Required";
  } else if (receivedRequired === 0) {
    // 2. If no required documents have been received: Not Received.
    status = "Not Received";
  } else if (receivedRequired < totalRequired) {
    // 3. If some required documents are received but others are missing: Partially Received.
    status = "Partially Received";
  } else {
    // All required documents have been received:
    // 4. If all required documents have been verified: All Verified.
    if (verifiedRequired === totalRequired) {
      status = "All Verified";
    } else if (underReviewRequired > 0) {
      // 5. If all required documents are uploaded but some are awaiting review: Pending Review.
      status = "Pending Review";
    } else {
      // 6. If all required documents have been uploaded and are awaiting no further review: All Received.
      status = "All Received";
    }
  }

  return {
    status,
    totalRequired,
    receivedRequired,
    verifiedRequired,
    underReviewRequired,
    actionRequiredCount,
    remainingRequired,
    percentage,
  };
}

export interface DocumentReceiptSummary {
  status: DocumentReceiptStatus | "No Requirements Configured";
  totalRequired: number;
  receivedRequired: number;
  remainingRequired: number;
  percentage: number;
  isExplicit: boolean;
  isManualOverride: boolean;
}

export function getStudentDocumentReceiptStatus(
  student: Student,
  docs: StudentDocument[],
): DocumentReceiptSummary {
  const required = docs.filter((d) => d.required);
  const totalRequired = required.length;
  const receivedRequired = required.filter((d) => isSubmitted(d.status)).length;
  const remainingRequired = Math.max(0, totalRequired - receivedRequired);
  const percentage = totalRequired > 0 ? Math.round((receivedRequired / totalRequired) * 100) : 0;

  if (student.documentReceiptStatus) {
    return {
      status: student.documentReceiptStatus,
      totalRequired,
      receivedRequired,
      remainingRequired,
      percentage,
      isExplicit: true,
      isManualOverride: true,
    };
  }

  if (totalRequired === 0) {
    return {
      status: "No Requirements Configured",
      totalRequired: 0,
      receivedRequired: 0,
      remainingRequired: 0,
      percentage: 0,
      isExplicit: false,
      isManualOverride: false,
    };
  }

  // Derive default status when not explicitly chosen yet:
  let defaultStatus: DocumentReceiptStatus;
  if (receivedRequired === 0) {
    defaultStatus = "Not Received";
  } else if (receivedRequired >= totalRequired) {
    defaultStatus = "Completely Received";
  } else {
    defaultStatus = "Partially Received";
  }

  return {
    status: defaultStatus,
    totalRequired,
    receivedRequired,
    remainingRequired,
    percentage,
    isExplicit: false,
    isManualOverride: false,
  };
}

export function groupedByCategory(docs: StudentDocument[], includeEmpty = true) {
  const groups: { category: DocumentCategory; items: StudentDocument[] }[] = [];
  for (const category of [
    "Identity",
    "Academic",
    "Language",
    "Financial",
    "Application",
    "University",
    "Visa",
    "Other",
  ] as DocumentCategory[]) {
    const items = docs.filter((d) => d.category === category);
    if (items.length || includeEmpty) groups.push({ category, items });
  }
  return groups;
}

export function generatePortalToken() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
  let out = "";
  for (let i = 0; i < 13; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

export function portalPath(token: string) {
  return `/student-upload/${token}`;
}

export function portalUrl(token: string) {
  const path = portalPath(token);
  if (typeof window === "undefined") return `https://abroadaspirants.example${path}`;
  const prefix =
    previewPathPrefix(window.location.hostname, window.location.pathname) ??
    /^\/hds-[a-z0-9]+-\d+-[a-z0-9]+(?=\/|$)/i.exec(window.location.pathname)?.[0] ??
    "";
  return `${window.location.origin}${prefix}${path}`;
}

export function formatBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export function validateUploadFile(file: File) {
  const name = file.name.trim();
  if (!name) return "File name is required.";
  if (name.length > FILE_RULES.maxNameLength) return "File name is too long.";
  const ext = name.includes(".") ? `.${name.split(".").pop()!.toLowerCase()}` : "";
  if (!FILE_RULES.allowedExtensions.includes(ext)) {
    return `Unsupported file type. Use ${FILE_RULES.allowedExtensions.join(", ")}.`;
  }
  if (file.size > FILE_RULES.maxBytes) {
    return `File is larger than ${formatBytes(FILE_RULES.maxBytes)}.`;
  }
  return null;
}

export function expiryFromPreset(
  preset: "never" | "24h" | "7d" | "30d" | "custom",
  custom?: string,
) {
  if (preset === "never") return undefined;
  if (preset === "custom") return custom || undefined;
  const days = preset === "24h" ? 1 : preset === "7d" ? 7 : 30;
  return new Date(Date.now() + days * 86400000).toISOString();
}

export function portalEffectiveStatus(
  portal: StudentDocumentPortal,
): StudentDocumentPortal["status"] {
  if (portal.status === "revoked") return "revoked";
  if (portal.expiresAt && new Date(portal.expiresAt).getTime() < Date.now()) return "expired";
  return portal.status;
}

export function defaultDocumentName(type: string, studentName: string, universityName?: string) {
  if (universityName) return `${type} — ${universityName}`;
  return `${type} — ${studentName}`;
}

export function buildRequirementDocs(
  student: Pick<Student, "id" | "name" | "country">,
  extras?: Array<{
    type: string;
    required?: boolean;
    universityId?: string;
    universityName?: string;
    course?: string;
  }>,
  now = new Date().toISOString(),
): Omit<StudentDocument, "id">[] {
  const rules = rulesForCountry(student.country);
  const rows: Omit<StudentDocument, "id">[] = rules.map((rule) => ({
    studentId: student.id,
    name: defaultDocumentName(rule.type, student.name),
    type: rule.type,
    category: categoryForType(rule.type),
    status: "pending",
    required: rule.required,
    priority: rule.priority ?? (rule.required ? "normal" : "optional"),
    version: 0,
    updatedAt: now,
    studentInstruction: rule.instruction,
  }));
  for (const extra of extras ?? []) {
    rows.push({
      studentId: student.id,
      name: defaultDocumentName(extra.type, student.name, extra.universityName),
      type: extra.type,
      category: extra.universityName ? "University" : categoryForType(extra.type),
      status: "pending",
      required: extra.required ?? true,
      priority: extra.required === false ? "optional" : "high",
      version: 0,
      updatedAt: now,
      universityId: extra.universityId,
      universityName: extra.universityName,
      course: extra.course,
    });
  }
  return rows;
}

export function statusLabel(status: DocumentStatus) {
  switch (status) {
    case "verified":
      return "Verified";
    case "uploaded":
      return "Uploaded";
    case "under_review":
      return "Under Review";
    case "pending":
      return "Pending";
    case "rejected":
      return "Rejected";
    case "expired":
      return "Expired";
  }
}

export function canPreview(fileType?: string, fileName?: string) {
  const t = (fileType || "").toLowerCase();
  const n = (fileName || "").toLowerCase();
  return t.startsWith("image/") || t === "application/pdf" || /\.(png|jpe?g|webp|gif|pdf)$/.test(n);
}

export function relativeShort(iso?: string) {
  if (!iso) return "—";
  const d = new Date(iso);
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const day = new Date(d);
  day.setHours(0, 0, 0, 0);
  const diff = (start.getTime() - day.getTime()) / 86400000;
  if (diff === 0) return "Today";
  if (diff === 1) return "Yesterday";
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

export function isOverdue(dueDate?: string, status?: DocumentStatus) {
  if (!dueDate) return false;
  if (status && isSubmitted(status)) return false;
  return new Date(dueDate).getTime() < Date.now();
}
