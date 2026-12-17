import { sql, type Kysely } from "kysely";

/**
 * Migration 003: Security, Server Sessions, Granular RBAC, Record Assignments,
 * Upload Tokens, Payment Integrity, and Immutable Audit Logs.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql
    .raw(
      `
    -- 1. Account lockout, password rotation & deactivation fields on users
    ALTER TABLE users ADD COLUMN IF NOT EXISTS failed_login_attempts INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS locked_until TIMESTAMPTZ;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS password_changed_at TIMESTAMPTZ;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS deactivated_at TIMESTAMPTZ;

    -- 2. Server-side PostgreSQL sessions table
    CREATE TABLE IF NOT EXISTS sessions (
      id UUID PRIMARY KEY,
      organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash VARCHAR(128) NOT NULL UNIQUE,
      refresh_token_hash VARCHAR(128) UNIQUE,
      token_family VARCHAR(64) NOT NULL,
      csrf_secret_hash VARCHAR(128) NOT NULL,
      ip_address VARCHAR(64),
      user_agent TEXT,
      last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      expires_at TIMESTAMPTZ NOT NULL,
      revoked_at TIMESTAMPTZ,
      revocation_reason VARCHAR(120),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS ix_sessions_user_active ON sessions (user_id, revoked_at, expires_at);
    CREATE INDEX IF NOT EXISTS ix_sessions_family ON sessions (token_family);

    -- 3. Failed & successful login attempt tracking
    CREATE TABLE IF NOT EXISTS login_attempts (
      id UUID PRIMARY KEY,
      organization_id UUID REFERENCES organizations(id) ON DELETE SET NULL,
      user_id UUID REFERENCES users(id) ON DELETE SET NULL,
      email VARCHAR(255) NOT NULL,
      ip_address VARCHAR(64),
      user_agent TEXT,
      success BOOLEAN NOT NULL,
      failure_reason VARCHAR(120),
      attempted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS ix_login_attempts_email_time ON login_attempts (email, attempted_at DESC);
    CREATE INDEX IF NOT EXISTS ix_login_attempts_ip_time ON login_attempts (ip_address, attempted_at DESC);

    -- 4. Password reset tokens (hashed, single-use, time-limited)
    CREATE TABLE IF NOT EXISTS password_reset_tokens (
      id UUID PRIMARY KEY,
      organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash VARCHAR(128) NOT NULL UNIQUE,
      expires_at TIMESTAMPTZ NOT NULL,
      used_at TIMESTAMPTZ,
      created_by_ip VARCHAR(64),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS ix_password_reset_user ON password_reset_tokens (user_id, expires_at);

    -- 5. Explicit student assignment history & active assignment enforcement
    CREATE TABLE IF NOT EXISTS student_assignments (
      id UUID PRIMARY KEY,
      organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      student_id UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
      assigned_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      unassigned_at TIMESTAMPTZ,
      notes TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE UNIQUE INDEX IF NOT EXISTS uq_student_assignments_active
      ON student_assignments (student_id)
      WHERE is_active = TRUE;
    CREATE INDEX IF NOT EXISTS ix_student_assignments_emp_active
      ON student_assignments (organization_id, employee_id, is_active);

    -- Backfill active assignments for existing assigned students idempotently
    INSERT INTO student_assignments (id, organization_id, student_id, employee_id, is_active, notes)
    SELECT s.id, s.organization_id, s.id, s.assigned_counselor_id, TRUE, 'Backfilled from students.assigned_counselor_id'
    FROM students s
    WHERE s.assigned_counselor_id IS NOT NULL
      AND NOT EXISTS (
        SELECT 1 FROM student_assignments sa WHERE sa.student_id = s.id AND sa.is_active = TRUE
      );

    -- 6. Hardened document upload tokens & vault fields
    CREATE TABLE IF NOT EXISTS document_upload_tokens (
      id UUID PRIMARY KEY,
      organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      student_id UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      token_hash VARCHAR(128) NOT NULL UNIQUE,
      allowed_categories JSONB NOT NULL DEFAULT '["Identity","Academic","Language","Financial","Application","University","Visa","Other"]'::jsonb,
      scopes JSONB NOT NULL DEFAULT '["documents:read","documents:upload"]'::jsonb,
      max_uploads INTEGER NOT NULL DEFAULT 25 CHECK (max_uploads > 0 AND max_uploads <= 200),
      uploads_count INTEGER NOT NULL DEFAULT 0 CHECK (uploads_count >= 0),
      expires_at TIMESTAMPTZ NOT NULL,
      revoked_at TIMESTAMPTZ,
      revoked_by_id UUID REFERENCES users(id) ON DELETE SET NULL,
      last_used_at TIMESTAMPTZ,
      created_by_id UUID REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS ix_doc_upload_tokens_student ON document_upload_tokens (organization_id, student_id);

    ALTER TABLE documents ADD COLUMN IF NOT EXISTS category VARCHAR(64) NOT NULL DEFAULT 'Other';
    ALTER TABLE documents ADD COLUMN IF NOT EXISTS quarantine_status VARCHAR(32) NOT NULL DEFAULT 'Clean';
    ALTER TABLE documents ADD COLUMN IF NOT EXISTS is_archived BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE documents ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ;
    ALTER TABLE document_versions ADD COLUMN IF NOT EXISTS storage_provider VARCHAR(32) NOT NULL DEFAULT 'local';

    CREATE INDEX IF NOT EXISTS ix_documents_org_student ON documents (organization_id, student_id);
    CREATE INDEX IF NOT EXISTS ix_applications_org_counselor ON applications (organization_id, assigned_counselor_id);
    CREATE INDEX IF NOT EXISTS ix_leads_org_counselor ON leads (organization_id, assigned_counselor_id);

    -- 7. Payment integrity, idempotency & immutable payment audit history
    DO $$
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_payments_amount_positive') THEN
        ALTER TABLE payments ADD CONSTRAINT chk_payments_amount_positive CHECK (amount > 0);
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_payments_paid_bounds') THEN
        ALTER TABLE payments ADD CONSTRAINT chk_payments_paid_bounds CHECK (paid_amount >= 0 AND paid_amount <= amount);
      END IF;
    END $$;

    CREATE TABLE IF NOT EXISTS payment_audit_history (
      id UUID PRIMARY KEY,
      organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      payment_id UUID NOT NULL REFERENCES payments(id) ON DELETE RESTRICT,
      student_id UUID NOT NULL REFERENCES students(id) ON DELETE RESTRICT,
      actor_id UUID REFERENCES users(id) ON DELETE SET NULL,
      event_type VARCHAR(64) NOT NULL,
      amount_delta NUMERIC(14,2) NOT NULL DEFAULT 0,
      previous_paid_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
      new_paid_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
      previous_status VARCHAR(32),
      new_status VARCHAR(32) NOT NULL,
      reference_number VARCHAR(120),
      notes TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS ix_payment_audit_payment ON payment_audit_history (payment_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS ix_payments_org_student ON payments (organization_id, student_id);

    CREATE TABLE IF NOT EXISTS idempotency_keys (
      id UUID PRIMARY KEY,
      organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      actor_id UUID REFERENCES users(id) ON DELETE SET NULL,
      scope VARCHAR(80) NOT NULL,
      idempotency_key VARCHAR(160) NOT NULL,
      request_hash VARCHAR(128) NOT NULL,
      response_status INTEGER NOT NULL,
      response_body JSONB NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (organization_id, scope, idempotency_key)
    );

    -- 8. Audit log enrichment & immutability
    ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS actor_role VARCHAR(64);
    ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS changed_fields JSONB NOT NULL DEFAULT '{}'::jsonb;
    ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS request_id VARCHAR(120);
    ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS user_agent TEXT;

    CREATE INDEX IF NOT EXISTS ix_audit_logs_action ON audit_logs (organization_id, action, created_at DESC);
    CREATE INDEX IF NOT EXISTS ix_audit_logs_request_id ON audit_logs (request_id);

    CREATE OR REPLACE FUNCTION prevent_audit_log_mutation()
    RETURNS trigger AS $$
    BEGIN
      RAISE EXCEPTION 'audit_logs are immutable and cannot be modified or deleted';
    END;
    $$ LANGUAGE plpgsql;

    DROP TRIGGER IF EXISTS trg_audit_logs_no_update ON audit_logs;
    CREATE TRIGGER trg_audit_logs_no_update
      BEFORE UPDATE ON audit_logs
      FOR EACH ROW EXECUTE FUNCTION prevent_audit_log_mutation();

    DROP TRIGGER IF EXISTS trg_audit_logs_no_delete ON audit_logs;
    CREATE TRIGGER trg_audit_logs_no_delete
      BEFORE DELETE ON audit_logs
      FOR EACH ROW EXECUTE FUNCTION prevent_audit_log_mutation();

    -- 9. Seed all 34 granular RBAC permissions idempotently
    INSERT INTO permissions (id, code, module, description) VALUES
      ('10000000-0000-4000-8000-000000000001', 'dashboard.view', 'dashboard', 'View role dashboard and permitted statistics'),
      ('10000000-0000-4000-8000-000000000002', 'employees.create', 'employees', 'Create employee accounts'),
      ('10000000-0000-4000-8000-000000000003', 'employees.read', 'employees', 'View employee records'),
      ('10000000-0000-4000-8000-000000000004', 'employees.update', 'employees', 'Update employee status and permissions'),
      ('10000000-0000-4000-8000-000000000005', 'employees.delete', 'employees', 'Deactivate or remove employees'),
      ('10000000-0000-4000-8000-000000000006', 'students.create', 'students', 'Create student records'),
      ('10000000-0000-4000-8000-000000000007', 'students.read', 'students', 'View student records'),
      ('10000000-0000-4000-8000-000000000008', 'students.update', 'students', 'Update student profiles and deferrals'),
      ('10000000-0000-4000-8000-000000000009', 'students.delete', 'students', 'Archive or delete student records'),
      ('10000000-0000-4000-8000-000000000010', 'students.assign', 'students', 'Assign students to counselors'),
      ('10000000-0000-4000-8000-000000000011', 'applications.create', 'applications', 'Create university applications'),
      ('10000000-0000-4000-8000-000000000012', 'applications.read', 'applications', 'View university applications'),
      ('10000000-0000-4000-8000-000000000013', 'applications.update', 'applications', 'Update application statuses'),
      ('10000000-0000-4000-8000-000000000014', 'applications.delete', 'applications', 'Cancel or archive applications'),
      ('10000000-0000-4000-8000-000000000015', 'documents.upload', 'documents', 'Upload student documents'),
      ('10000000-0000-4000-8000-000000000016', 'documents.read', 'documents', 'View and download authorized documents'),
      ('10000000-0000-4000-8000-000000000017', 'documents.verify', 'documents', 'Verify student documents'),
      ('10000000-0000-4000-8000-000000000018', 'documents.reject', 'documents', 'Reject or request replacement documents'),
      ('10000000-0000-4000-8000-000000000019', 'documents.delete', 'documents', 'Archive or delete student documents'),
      ('10000000-0000-4000-8000-000000000020', 'universities.read', 'universities', 'View universities and shortlists'),
      ('10000000-0000-4000-8000-000000000021', 'universities.manage', 'universities', 'Create and manage universities'),
      ('10000000-0000-4000-8000-000000000022', 'eligibility.evaluate', 'eligibility', 'Run student eligibility evaluations'),
      ('10000000-0000-4000-8000-000000000023', 'payments.create', 'payments', 'Create payment records and invoices'),
      ('10000000-0000-4000-8000-000000000024', 'payments.read', 'payments', 'View payment records and balances'),
      ('10000000-0000-4000-8000-000000000025', 'payments.update', 'payments', 'Record partial payments or refunds'),
      ('10000000-0000-4000-8000-000000000026', 'payments.delete', 'payments', 'Void uncollected payment drafts'),
      ('10000000-0000-4000-8000-000000000027', 'leads.create', 'leads', 'Create lead records'),
      ('10000000-0000-4000-8000-000000000028', 'leads.read', 'leads', 'View lead records'),
      ('10000000-0000-4000-8000-000000000029', 'leads.update', 'leads', 'Update and convert leads'),
      ('10000000-0000-4000-8000-000000000030', 'leads.delete', 'leads', 'Delete lead records'),
      ('10000000-0000-4000-8000-000000000031', 'reports.view', 'reports', 'View organization analytics and reports'),
      ('10000000-0000-4000-8000-000000000032', 'reports.export', 'reports', 'Export analytics and operational reports'),
      ('10000000-0000-4000-8000-000000000033', 'audit.read', 'audit', 'View immutable audit logs'),
      ('10000000-0000-4000-8000-000000000034', 'settings.manage', 'settings', 'Manage organization security and settings'),
      ('10000000-0000-4000-8000-000000000035', 'upload_tokens.manage', 'documents', 'Create and revoke student upload portal tokens')
    ON CONFLICT (code) DO NOTHING;
  `,
    )
    .execute(db);
}

export async function down(): Promise<void> {
  // Non-destructive rollback policy.
}
