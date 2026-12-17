import type { Generated } from "kysely";

export interface OrganizationsTable {
  id: string;
  name: string;
  slug: string;
  is_active: Generated<boolean>;
  plan_tier: Generated<string>;
  primary_email: string | null;
  phone: string | null;
  country: string | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface UsersTable {
  id: string;
  organization_id: string;
  branch_id: string | null;
  email: string;
  full_name: string;
  password_hash: string;
  is_active: Generated<boolean>;
  is_super_admin: Generated<boolean>;
  mfa_enabled: Generated<boolean>;
  mfa_secret: string | null;
  failed_login_attempts: Generated<number>;
  locked_until: Date | null;
  password_changed_at: Date | null;
  deactivated_at: Date | null;
  last_login_at: Date | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface RolesTable {
  id: string;
  organization_id: string | null;
  name: string;
  description: string | null;
  is_system: Generated<boolean>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface PermissionsTable {
  id: string;
  code: string;
  module: string;
  description: string | null;
}

export interface UserRolesTable {
  id: string;
  user_id: string;
  role_id: string;
}

export interface RolePermissionsTable {
  id: string;
  role_id: string;
  permission_id: string;
}

export interface EmployeesTable {
  id: string;
  organization_id: string;
  user_id: string;
  branch_id: string | null;
  employee_code: string;
  department: Generated<string>;
  designation: Generated<string>;
  phone: string | null;
  max_active_students: Generated<number>;
  is_active: Generated<boolean>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface SessionsTable {
  id: string;
  organization_id: string;
  user_id: string;
  token_hash: string;
  refresh_token_hash: string | null;
  token_family: string;
  csrf_secret_hash: string;
  ip_address: string | null;
  user_agent: string | null;
  last_seen_at: Generated<Date>;
  expires_at: Date;
  revoked_at: Date | null;
  revocation_reason: string | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface LoginAttemptsTable {
  id: string;
  organization_id: string | null;
  user_id: string | null;
  email: string;
  ip_address: string | null;
  user_agent: string | null;
  success: boolean;
  failure_reason: string | null;
  attempted_at: Generated<Date>;
}

export interface PasswordResetTokensTable {
  id: string;
  organization_id: string;
  user_id: string;
  token_hash: string;
  expires_at: Date;
  used_at: Date | null;
  created_by_ip: string | null;
  created_at: Generated<Date>;
}

export interface StudentsTable {
  id: string;
  organization_id: string;
  branch_id: string | null;
  assigned_counselor_id: string | null;
  student_code: string;
  first_name: string;
  last_name: string;
  email: string;
  phone: string;
  date_of_birth: Date | null;
  nationality: string | null;
  passport_number: string | null;
  passport_expiry: Date | null;
  intake: string;
  intake_status: Generated<string>;
  original_intake: string | null;
  deferred_from_intake: string | null;
  next_preferred_intake: string | null;
  deferral_date: Date | null;
  deferral_reason: string | null;
  visa_status: Generated<string>;
  notes: string | null;
  extra_metadata: Generated<Record<string, unknown>>;
  version: Generated<number>;
  is_archived: Generated<boolean>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface StudentAssignmentsTable {
  id: string;
  organization_id: string;
  student_id: string;
  employee_id: string;
  assigned_by_user_id: string | null;
  is_active: Generated<boolean>;
  assigned_at: Generated<Date>;
  unassigned_at: Date | null;
  notes: string | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface ApplicationsTable {
  id: string;
  organization_id: string;
  student_id: string;
  university_id: string;
  program_id: string | null;
  assigned_counselor_id: string | null;
  application_ref: string;
  intake: string;
  process_type: Generated<string>;
  status: Generated<string>;
  deadline_date: Date | null;
  submitted_at: Date | null;
  notes: string | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface DocumentsTable {
  id: string;
  organization_id: string;
  student_id: string;
  request_id: string | null;
  document_type: string;
  category: Generated<string>;
  title: string;
  status: Generated<string>;
  current_version: Generated<number>;
  scan_status: Generated<string>;
  quarantine_status: Generated<string>;
  ocr_status: Generated<string>;
  extracted_data: Generated<Record<string, unknown>>;
  is_archived: Generated<boolean>;
  archived_at: Date | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface DocumentVersionsTable {
  id: string;
  organization_id: string;
  document_id: string;
  version_number: number;
  object_key: string;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  sha256_checksum: string;
  storage_provider: Generated<string>;
  uploaded_by_id: string | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface DocumentUploadTokensTable {
  id: string;
  organization_id: string;
  student_id: string;
  token_hash: string;
  allowed_categories: Generated<string[]>;
  scopes: Generated<string[]>;
  max_uploads: Generated<number>;
  uploads_count: Generated<number>;
  expires_at: Date;
  revoked_at: Date | null;
  revoked_by_id: string | null;
  last_used_at: Date | null;
  created_by_id: string | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface PaymentsTable {
  id: string;
  organization_id: string;
  student_id: string;
  category: string;
  amount: string;
  paid_amount: Generated<string>;
  currency: Generated<string>;
  status: Generated<string>;
  due_date: Date | null;
  razorpay_order_id: string | null;
  razorpay_payment_id: string | null;
  paid_at: Date | null;
  notes: string | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface PaymentAuditHistoryTable {
  id: string;
  organization_id: string;
  payment_id: string;
  student_id: string;
  actor_id: string | null;
  event_type: string;
  amount_delta: Generated<string>;
  previous_paid_amount: Generated<string>;
  new_paid_amount: Generated<string>;
  previous_status: string | null;
  new_status: string;
  reference_number: string | null;
  notes: string | null;
  created_at: Generated<Date>;
}

export interface AuditLogsTable {
  id: string;
  organization_id: string;
  actor_id: string | null;
  actor_email: string | null;
  actor_role: string | null;
  action: string;
  resource_type: string;
  resource_id: string | null;
  changed_fields: Generated<Record<string, unknown>>;
  request_id: string | null;
  ip_address: string | null;
  user_agent: string | null;
  metadata_json: Generated<Record<string, unknown>>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface Database {
  organizations: OrganizationsTable;
  users: UsersTable;
  roles: RolesTable;
  permissions: PermissionsTable;
  user_roles: UserRolesTable;
  role_permissions: RolePermissionsTable;
  employees: EmployeesTable;
  sessions: SessionsTable;
  login_attempts: LoginAttemptsTable;
  password_reset_tokens: PasswordResetTokensTable;
  students: StudentsTable;
  student_assignments: StudentAssignmentsTable;
  applications: ApplicationsTable;
  documents: DocumentsTable;
  document_versions: DocumentVersionsTable;
  document_upload_tokens: DocumentUploadTokensTable;
  payments: PaymentsTable;
  payment_audit_history: PaymentAuditHistoryTable;
  audit_logs: AuditLogsTable;
}
