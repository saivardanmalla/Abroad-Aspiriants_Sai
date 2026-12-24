import type { Db } from "mongodb";

export const COLLECTIONS = {
  organizations: "organizations",
  branches: "branches",
  organizationSettings: "organization_settings",
  users: "users",
  roles: "roles",
  permissions: "permissions",
  userRoles: "user_roles",
  rolePermissions: "role_permissions",
  employees: "employees",
  sessions: "sessions",
  refreshSessions: "refresh_sessions",
  loginAttempts: "login_attempts",
  passwordResetTokens: "password_reset_tokens",
  students: "students",
  studentAssignments: "student_assignments",
  studentQualifications: "student_qualifications",
  studentTestScores: "student_test_scores",
  studentPreferences: "student_preferences",
  studentDeferralEvents: "student_deferral_events",
  leads: "leads",
  leadActivities: "lead_activities",
  universities: "universities",
  universityPrograms: "university_programs",
  eligibilityRequirements: "eligibility_requirements",
  universityShortlists: "university_shortlists",
  applications: "applications",
  applicationStatusHistory: "application_status_history",
  documentRequests: "document_requests",
  documents: "documents",
  documentVersions: "document_versions",
  documentVerifications: "document_verifications",
  documentUploadTokens: "document_upload_tokens",
  studentAccessTokens: "student_access_tokens",
  payments: "payments",
  paymentAuditHistory: "payment_audit_history",
  invoices: "invoices",
  refunds: "refunds",
  paymentWebhookEvents: "payment_webhook_events",
  idempotencyKeys: "idempotency_keys",
  visaApplications: "visa_applications",
  visaAppointments: "visa_appointments",
  tasks: "tasks",
  notifications: "notifications",
  auditLogs: "audit_logs",
  counters: "counters",
} as const;

export type CollectionName = (typeof COLLECTIONS)[keyof typeof COLLECTIONS];

export async function ensureIndexes(db: Db): Promise<void> {
  await Promise.all([
    // Organizations & settings
    db.collection(COLLECTIONS.organizations).createIndex({ id: 1 }, { unique: true }),
    db.collection(COLLECTIONS.organizations).createIndex({ slug: 1 }, { unique: true }),
    db.collection(COLLECTIONS.branches).createIndex({ id: 1 }, { unique: true }),
    db
      .collection(COLLECTIONS.branches)
      .createIndex({ organization_id: 1, code: 1 }, { unique: true }),
    db.collection(COLLECTIONS.organizationSettings).createIndex({ id: 1 }, { unique: true }),
    db
      .collection(COLLECTIONS.organizationSettings)
      .createIndex({ organization_id: 1 }, { unique: true }),

    // Users & RBAC
    db.collection(COLLECTIONS.users).createIndex({ id: 1 }, { unique: true }),
    db
      .collection(COLLECTIONS.users)
      .createIndex({ organization_id: 1, email: 1 }, { unique: true }),
    db.collection(COLLECTIONS.users).createIndex({ email: 1 }),
    db.collection(COLLECTIONS.roles).createIndex({ id: 1 }, { unique: true }),
    db
      .collection(COLLECTIONS.roles)
      .createIndex({ organization_id: 1, name: 1 }, { unique: true }),
    db.collection(COLLECTIONS.permissions).createIndex({ id: 1 }, { unique: true }),
    db.collection(COLLECTIONS.permissions).createIndex({ code: 1 }, { unique: true }),
    db
      .collection(COLLECTIONS.userRoles)
      .createIndex({ user_id: 1, role_id: 1 }, { unique: true }),
    db
      .collection(COLLECTIONS.rolePermissions)
      .createIndex({ role_id: 1, permission_id: 1 }, { unique: true }),
    db.collection(COLLECTIONS.employees).createIndex({ id: 1 }, { unique: true }),
    db.collection(COLLECTIONS.employees).createIndex({ user_id: 1 }, { unique: true }),
    db.collection(COLLECTIONS.employees).createIndex({ organization_id: 1, is_active: 1 }),

    // Sessions & auth tokens
    db.collection(COLLECTIONS.sessions).createIndex({ id: 1 }, { unique: true }),
    db.collection(COLLECTIONS.sessions).createIndex({ token_hash: 1 }, { unique: true }),
    db
      .collection(COLLECTIONS.sessions)
      .createIndex({ refresh_token_hash: 1 }, { unique: true, sparse: true }),
    db.collection(COLLECTIONS.sessions).createIndex({ user_id: 1, created_at: -1 }),
    db.collection(COLLECTIONS.sessions).createIndex({ token_family: 1 }),
    db.collection(COLLECTIONS.loginAttempts).createIndex({ attempted_at: -1 }),
    db.collection(COLLECTIONS.passwordResetTokens).createIndex({ id: 1 }, { unique: true }),
    db
      .collection(COLLECTIONS.passwordResetTokens)
      .createIndex({ token_hash: 1 }, { unique: true }),

    // Students
    db.collection(COLLECTIONS.students).createIndex({ id: 1 }, { unique: true }),
    db
      .collection(COLLECTIONS.students)
      .createIndex({ organization_id: 1, student_code: 1 }, { unique: true }),
    db
      .collection(COLLECTIONS.students)
      .createIndex({ organization_id: 1, assigned_counselor_id: 1 }),
    db
      .collection(COLLECTIONS.students)
      .createIndex({ organization_id: 1, is_archived: 1, updated_at: -1 }),
    db.collection(COLLECTIONS.students).createIndex({ organization_id: 1, application_id: 1 }),
    db.collection(COLLECTIONS.students).createIndex({ organization_id: 1, intake_status: 1 }),
    db
      .collection(COLLECTIONS.studentAssignments)
      .createIndex({ student_id: 1, is_active: 1, employee_id: 1 }),
    db.collection(COLLECTIONS.studentQualifications).createIndex({ organization_id: 1, student_id: 1 }),
    db.collection(COLLECTIONS.studentTestScores).createIndex({ organization_id: 1, student_id: 1 }),
    db.collection(COLLECTIONS.studentPreferences).createIndex({ student_id: 1 }, { unique: true }),
    db.collection(COLLECTIONS.studentDeferralEvents).createIndex({ student_id: 1, created_at: -1 }),

    // Leads & Universities
    db.collection(COLLECTIONS.leads).createIndex({ id: 1 }, { unique: true }),
    db.collection(COLLECTIONS.leads).createIndex({ organization_id: 1, assigned_counselor_id: 1 }),
    db.collection(COLLECTIONS.leads).createIndex({ organization_id: 1, phone: 1 }),
    db.collection(COLLECTIONS.leads).createIndex({ organization_id: 1, email: 1 }),
    db.collection(COLLECTIONS.universities).createIndex({ id: 1 }, { unique: true }),
    db.collection(COLLECTIONS.universities).createIndex({ organization_id: 1, ranking: 1 }),
    db.collection(COLLECTIONS.universityPrograms).createIndex({ id: 1 }, { unique: true }),
    db.collection(COLLECTIONS.universityPrograms).createIndex({ university_id: 1 }),
    db
      .collection(COLLECTIONS.eligibilityRequirements)
      .createIndex({ program_id: 1 }, { unique: true }),
    db
      .collection(COLLECTIONS.universityShortlists)
      .createIndex({ student_id: 1, program_id: 1 }, { unique: true }),

    // Applications
    db.collection(COLLECTIONS.applications).createIndex({ id: 1 }, { unique: true }),
    db
      .collection(COLLECTIONS.applications)
      .createIndex({ organization_id: 1, assigned_counselor_id: 1 }),
    db.collection(COLLECTIONS.applications).createIndex({ student_id: 1 }),
    db.collection(COLLECTIONS.applicationStatusHistory).createIndex({ application_id: 1 }),

    // Documents & portal tokens
    db.collection(COLLECTIONS.documents).createIndex({ id: 1 }, { unique: true }),
    db.collection(COLLECTIONS.documents).createIndex({ organization_id: 1, student_id: 1 }),
    db
      .collection(COLLECTIONS.documents)
      .createIndex({ organization_id: 1, is_archived: 1, updated_at: -1 }),
    db
      .collection(COLLECTIONS.documentVersions)
      .createIndex({ document_id: 1, version_number: 1 }, { unique: true }),
    db
      .collection(COLLECTIONS.documentVersions)
      .createIndex({ organization_id: 1, document_id: 1, version_number: -1 }),
    db.collection(COLLECTIONS.documentVerifications).createIndex({ document_id: 1 }),
    db.collection(COLLECTIONS.documentUploadTokens).createIndex({ id: 1 }, { unique: true }),
    db
      .collection(COLLECTIONS.documentUploadTokens)
      .createIndex({ token_hash: 1 }, { unique: true }),
    db.collection(COLLECTIONS.studentAccessTokens).createIndex({ id: 1 }, { unique: true }),
    db
      .collection(COLLECTIONS.studentAccessTokens)
      .createIndex({ token_hash: 1 }, { unique: true }),

    // Payments, invoices, webhooks, idempotency
    db.collection(COLLECTIONS.payments).createIndex({ id: 1 }, { unique: true }),
    db.collection(COLLECTIONS.payments).createIndex({ organization_id: 1, student_id: 1 }),
    db.collection(COLLECTIONS.payments).createIndex({ organization_id: 1, updated_at: -1 }),
    db
      .collection(COLLECTIONS.payments)
      .createIndex({ razorpay_order_id: 1 }, { unique: true, sparse: true }),
    db.collection(COLLECTIONS.paymentAuditHistory).createIndex({ payment_id: 1, created_at: -1 }),
    db.collection(COLLECTIONS.paymentAuditHistory).createIndex({ organization_id: 1, created_at: -1 }),
    db.collection(COLLECTIONS.invoices).createIndex({ id: 1 }, { unique: true }),
    db
      .collection(COLLECTIONS.invoices)
      .createIndex({ organization_id: 1, invoice_number: 1 }, { unique: true }),
    db.collection(COLLECTIONS.refunds).createIndex({ payment_id: 1 }),
    db
      .collection(COLLECTIONS.paymentWebhookEvents)
      .createIndex({ event_id: 1 }, { unique: true }),
    db
      .collection(COLLECTIONS.idempotencyKeys)
      .createIndex({ organization_id: 1, scope: 1, idempotency_key: 1 }, { unique: true }),

    // Visa, tasks, notifications, audit logs
    db.collection(COLLECTIONS.visaApplications).createIndex({ id: 1 }, { unique: true }),
    db.collection(COLLECTIONS.visaApplications).createIndex({ organization_id: 1, student_id: 1 }),
    db.collection(COLLECTIONS.visaAppointments).createIndex({ visa_application_id: 1 }),
    db.collection(COLLECTIONS.tasks).createIndex({ organization_id: 1, assignee_id: 1 }),
    db
      .collection(COLLECTIONS.notifications)
      .createIndex({ dedup_key: 1 }, { unique: true, sparse: true }),
    db.collection(COLLECTIONS.auditLogs).createIndex({ organization_id: 1, created_at: -1 }),
    db.collection(COLLECTIONS.counters).createIndex({ key: 1 }, { unique: true }),
  ]);
}
