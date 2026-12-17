export const USER_ROLES = ["admin", "employee"] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const INTAKE_STATUSES = ["Current Intake", "Deferred", "Reactivated"] as const;
export type IntakeStatus = (typeof INTAKE_STATUSES)[number];

export const APPLICATION_PROCESS_TYPES = [
  "Complete Process",
  "Admission Process Only",
  "Visa Process Only",
  "Legacy / Unspecified",
] as const;
export type ApplicationProcessType = (typeof APPLICATION_PROCESS_TYPES)[number];

export const DOCUMENT_RECEIPT_STATUSES = [
  "Pending",
  "Partially Received",
  "Received",
  "Verified",
] as const;
export type DocumentReceiptStatus = (typeof DOCUMENT_RECEIPT_STATUSES)[number];

export const DOCUMENT_CATEGORIES = [
  "Identity",
  "Academic",
  "Language",
  "Financial",
  "Application",
  "University",
  "Visa",
  "Other",
] as const;
export type DocumentCategory = (typeof DOCUMENT_CATEGORIES)[number];

export const ALL_PERMISSIONS = [
  "dashboard.view",
  "employees.create",
  "employees.read",
  "employees.update",
  "employees.delete",
  "students.create",
  "students.read",
  "students.update",
  "students.delete",
  "students.assign",
  "applications.create",
  "applications.read",
  "applications.update",
  "applications.delete",
  "documents.upload",
  "documents.read",
  "documents.verify",
  "documents.reject",
  "documents.delete",
  "universities.read",
  "universities.manage",
  "eligibility.evaluate",
  "payments.create",
  "payments.read",
  "payments.update",
  "payments.delete",
  "leads.create",
  "leads.read",
  "leads.update",
  "leads.delete",
  "reports.view",
  "reports.export",
  "audit.read",
  "settings.manage",
  "upload_tokens.manage",
] as const;
export type PermissionCode = (typeof ALL_PERMISSIONS)[number];

export const DEFAULT_EMPLOYEE_PERMISSIONS: readonly PermissionCode[] = [
  "dashboard.view",
  "students.create",
  "students.read",
  "students.update",
  "applications.create",
  "applications.read",
  "applications.update",
  "documents.upload",
  "documents.read",
  "documents.verify",
  "documents.reject",
  "universities.read",
  "eligibility.evaluate",
  "leads.create",
  "leads.read",
  "leads.update",
  "upload_tokens.manage",
] as const;
