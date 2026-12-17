import { sql, type Kysely } from "kysely";

/**
 * Migration 002: Idempotent Core 37-Table CRM Schema.
 * Safe on existing PostgreSQL databases (preserves all existing records).
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql
    .raw(
      `
    CREATE TABLE IF NOT EXISTS organizations (
      id UUID PRIMARY KEY,
      name VARCHAR(200) NOT NULL,
      slug VARCHAR(120) NOT NULL UNIQUE,
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      plan_tier VARCHAR(50) NOT NULL DEFAULT 'enterprise',
      primary_email VARCHAR(255),
      phone VARCHAR(40),
      country VARCHAR(100),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS branches (
      id UUID PRIMARY KEY,
      organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      name VARCHAR(160) NOT NULL,
      code VARCHAR(40) NOT NULL,
      city VARCHAR(100),
      country VARCHAR(100),
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (organization_id, code)
    );

    CREATE TABLE IF NOT EXISTS organization_settings (
      id UUID PRIMARY KEY,
      organization_id UUID NOT NULL UNIQUE REFERENCES organizations(id) ON DELETE CASCADE,
      default_currency VARCHAR(10) NOT NULL DEFAULT 'INR',
      timezone VARCHAR(64) NOT NULL DEFAULT 'Asia/Kolkata',
      workflow_config JSONB NOT NULL DEFAULT '{}'::jsonb,
      notification_config JSONB NOT NULL DEFAULT '{}'::jsonb,
      storage_policy JSONB NOT NULL DEFAULT '{}'::jsonb,
      retention_days INTEGER NOT NULL DEFAULT 2555,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS users (
      id UUID PRIMARY KEY,
      organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      branch_id UUID REFERENCES branches(id) ON DELETE SET NULL,
      email VARCHAR(255) NOT NULL,
      full_name VARCHAR(200) NOT NULL,
      password_hash VARCHAR(255) NOT NULL,
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      is_super_admin BOOLEAN NOT NULL DEFAULT FALSE,
      mfa_enabled BOOLEAN NOT NULL DEFAULT FALSE,
      mfa_secret VARCHAR(64),
      last_login_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (organization_id, email)
    );

    CREATE TABLE IF NOT EXISTS roles (
      id UUID PRIMARY KEY,
      organization_id UUID REFERENCES organizations(id) ON DELETE CASCADE,
      name VARCHAR(64) NOT NULL,
      description VARCHAR(255),
      is_system BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (organization_id, name)
    );

    CREATE TABLE IF NOT EXISTS permissions (
      id UUID PRIMARY KEY,
      code VARCHAR(120) NOT NULL UNIQUE,
      module VARCHAR(64) NOT NULL,
      description VARCHAR(255)
    );

    CREATE TABLE IF NOT EXISTS user_roles (
      id UUID PRIMARY KEY,
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role_id UUID NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
      UNIQUE (user_id, role_id)
    );

    CREATE TABLE IF NOT EXISTS role_permissions (
      id UUID PRIMARY KEY,
      role_id UUID NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
      permission_id UUID NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
      UNIQUE (role_id, permission_id)
    );

    CREATE TABLE IF NOT EXISTS employees (
      id UUID PRIMARY KEY,
      organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      user_id UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      branch_id UUID REFERENCES branches(id) ON DELETE SET NULL,
      employee_code VARCHAR(40) NOT NULL,
      department VARCHAR(100) NOT NULL DEFAULT 'Counseling',
      designation VARCHAR(100) NOT NULL DEFAULT 'Counselor',
      phone VARCHAR(40),
      max_active_students INTEGER NOT NULL DEFAULT 50,
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS refresh_sessions (
      id UUID PRIMARY KEY,
      organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash VARCHAR(128) NOT NULL UNIQUE,
      token_family VARCHAR(64) NOT NULL,
      user_agent TEXT,
      ip_address VARCHAR(64),
      expires_at TIMESTAMPTZ NOT NULL,
      revoked_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS students (
      id UUID PRIMARY KEY,
      organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      branch_id UUID REFERENCES branches(id) ON DELETE SET NULL,
      assigned_counselor_id UUID REFERENCES employees(id) ON DELETE SET NULL,
      student_code VARCHAR(40) NOT NULL,
      first_name VARCHAR(100) NOT NULL,
      last_name VARCHAR(100) NOT NULL,
      email VARCHAR(255) NOT NULL,
      phone VARCHAR(40) NOT NULL,
      date_of_birth DATE,
      nationality VARCHAR(100),
      passport_number VARCHAR(64),
      passport_expiry DATE,
      intake VARCHAR(64) NOT NULL,
      intake_status VARCHAR(64) NOT NULL DEFAULT 'Current Intake Student',
      original_intake VARCHAR(64),
      deferred_from_intake VARCHAR(64),
      next_preferred_intake VARCHAR(64),
      deferral_date DATE,
      deferral_reason TEXT,
      visa_status VARCHAR(64) NOT NULL DEFAULT 'Not Started',
      notes TEXT,
      extra_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      version INTEGER NOT NULL DEFAULT 1,
      is_archived BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (organization_id, student_code)
    );

    CREATE INDEX IF NOT EXISTS ix_students_org_counselor ON students (organization_id, assigned_counselor_id);
    CREATE INDEX IF NOT EXISTS ix_students_org_status ON students (organization_id, intake_status);

    CREATE TABLE IF NOT EXISTS student_qualifications (
      id UUID PRIMARY KEY,
      organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      student_id UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      level VARCHAR(64) NOT NULL,
      institution VARCHAR(255) NOT NULL,
      board_or_university VARCHAR(255),
      field_of_study VARCHAR(160),
      graduation_year INTEGER,
      cgpa NUMERIC(5,2),
      percentage NUMERIC(5,2),
      backlogs INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS student_test_scores (
      id UUID PRIMARY KEY,
      organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      student_id UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      test_type VARCHAR(32) NOT NULL,
      overall_score NUMERIC(6,2) NOT NULL,
      sub_scores JSONB NOT NULL DEFAULT '{}'::jsonb,
      test_date DATE,
      expiry_date DATE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS student_preferences (
      id UUID PRIMARY KEY,
      organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      student_id UUID NOT NULL UNIQUE REFERENCES students(id) ON DELETE CASCADE,
      preferred_countries JSONB NOT NULL DEFAULT '[]'::jsonb,
      preferred_courses JSONB NOT NULL DEFAULT '[]'::jsonb,
      preferred_universities JSONB NOT NULL DEFAULT '[]'::jsonb,
      budget_min NUMERIC(14,2),
      budget_max NUMERIC(14,2),
      budget_currency VARCHAR(10) NOT NULL DEFAULT 'USD',
      work_experience_months INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS student_deferral_events (
      id UUID PRIMARY KEY,
      organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      student_id UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      deferred_from_intake VARCHAR(64) NOT NULL,
      next_preferred_intake VARCHAR(64) NOT NULL,
      deferral_date DATE NOT NULL,
      deferral_reason TEXT,
      recorded_by_id UUID REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS leads (
      id UUID PRIMARY KEY,
      organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      branch_id UUID REFERENCES branches(id) ON DELETE SET NULL,
      assigned_counselor_id UUID REFERENCES employees(id) ON DELETE SET NULL,
      converted_student_id UUID REFERENCES students(id) ON DELETE SET NULL,
      full_name VARCHAR(200) NOT NULL,
      email VARCHAR(255),
      phone VARCHAR(40) NOT NULL,
      source VARCHAR(64) NOT NULL DEFAULT 'Direct Inquiry',
      stage VARCHAR(64) NOT NULL DEFAULT 'New Lead',
      priority VARCHAR(32) NOT NULL DEFAULT 'Medium',
      target_country VARCHAR(100),
      target_intake VARCHAR(64),
      next_follow_up_at TIMESTAMPTZ,
      notes TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS lead_activities (
      id UUID PRIMARY KEY,
      organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      lead_id UUID NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
      actor_id UUID REFERENCES users(id) ON DELETE SET NULL,
      activity_type VARCHAR(64) NOT NULL,
      summary TEXT NOT NULL,
      metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS universities (
      id UUID PRIMARY KEY,
      organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      name VARCHAR(255) NOT NULL,
      country VARCHAR(100) NOT NULL,
      city VARCHAR(100),
      ranking INTEGER,
      ranking_source VARCHAR(100),
      ranking_updated_at DATE,
      is_partner BOOLEAN NOT NULL DEFAULT FALSE,
      website_url VARCHAR(500),
      required_documents JSONB NOT NULL DEFAULT '[]'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS university_programs (
      id UUID PRIMARY KEY,
      organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      university_id UUID NOT NULL REFERENCES universities(id) ON DELETE CASCADE,
      name VARCHAR(255) NOT NULL,
      degree_level VARCHAR(64) NOT NULL,
      duration_months INTEGER,
      tuition_fee NUMERIC(14,2) NOT NULL DEFAULT 0,
      application_fee NUMERIC(14,2) NOT NULL DEFAULT 0,
      currency VARCHAR(10) NOT NULL DEFAULT 'USD',
      official_url VARCHAR(500),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS eligibility_requirements (
      id UUID PRIMARY KEY,
      organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      program_id UUID NOT NULL UNIQUE REFERENCES university_programs(id) ON DELETE CASCADE,
      min_cgpa NUMERIC(5,2),
      min_percentage NUMERIC(5,2),
      min_ielts NUMERIC(4,2),
      min_toefl INTEGER,
      min_pte INTEGER,
      min_duolingo INTEGER,
      min_gre INTEGER,
      min_gmat INTEGER,
      min_work_exp_months INTEGER NOT NULL DEFAULT 0,
      max_backlogs INTEGER,
      required_degree_level VARCHAR(64),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS university_shortlists (
      id UUID PRIMARY KEY,
      organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      student_id UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      university_id UUID NOT NULL REFERENCES universities(id) ON DELETE CASCADE,
      program_id UUID NOT NULL REFERENCES university_programs(id) ON DELETE CASCADE,
      category VARCHAR(32) NOT NULL,
      rationale TEXT NOT NULL,
      is_counselor_override BOOLEAN NOT NULL DEFAULT FALSE,
      created_by_id UUID REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (student_id, program_id)
    );

    CREATE TABLE IF NOT EXISTS applications (
      id UUID PRIMARY KEY,
      organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      student_id UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      university_id UUID NOT NULL REFERENCES universities(id) ON DELETE RESTRICT,
      program_id UUID REFERENCES university_programs(id) ON DELETE SET NULL,
      assigned_counselor_id UUID REFERENCES employees(id) ON DELETE SET NULL,
      application_ref VARCHAR(64) NOT NULL,
      intake VARCHAR(64) NOT NULL,
      process_type VARCHAR(64) NOT NULL DEFAULT 'Complete Process',
      status VARCHAR(64) NOT NULL DEFAULT 'Added newly',
      deadline_date DATE,
      submitted_at TIMESTAMPTZ,
      notes TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS application_status_history (
      id UUID PRIMARY KEY,
      organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      application_id UUID NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
      from_status VARCHAR(64),
      to_status VARCHAR(64) NOT NULL,
      changed_by_id UUID REFERENCES users(id) ON DELETE SET NULL,
      comment TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS document_requests (
      id UUID PRIMARY KEY,
      organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      student_id UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      requested_by_id UUID REFERENCES users(id) ON DELETE SET NULL,
      document_type VARCHAR(100) NOT NULL,
      title VARCHAR(200) NOT NULL,
      instructions TEXT,
      due_date DATE,
      status VARCHAR(32) NOT NULL DEFAULT 'Requested',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS documents (
      id UUID PRIMARY KEY,
      organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      student_id UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      request_id UUID REFERENCES document_requests(id) ON DELETE SET NULL,
      document_type VARCHAR(100) NOT NULL,
      title VARCHAR(255) NOT NULL,
      status VARCHAR(32) NOT NULL DEFAULT 'Uploaded',
      current_version INTEGER NOT NULL DEFAULT 1,
      scan_status VARCHAR(32) NOT NULL DEFAULT 'Pending',
      ocr_status VARCHAR(32) NOT NULL DEFAULT 'Pending',
      extracted_data JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS document_versions (
      id UUID PRIMARY KEY,
      organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      document_id UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
      version_number INTEGER NOT NULL,
      object_key VARCHAR(500) NOT NULL,
      file_name VARCHAR(255) NOT NULL,
      mime_type VARCHAR(120) NOT NULL,
      size_bytes BIGINT NOT NULL,
      sha256_checksum VARCHAR(64) NOT NULL,
      uploaded_by_id UUID REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS document_verifications (
      id UUID PRIMARY KEY,
      organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      document_id UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
      verifier_id UUID REFERENCES users(id) ON DELETE SET NULL,
      decision VARCHAR(32) NOT NULL,
      notes TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS student_access_tokens (
      id UUID PRIMARY KEY,
      organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      student_id UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      token_hash VARCHAR(128) NOT NULL UNIQUE,
      scopes JSONB NOT NULL DEFAULT '[]'::jsonb,
      expires_at TIMESTAMPTZ NOT NULL,
      revoked_at TIMESTAMPTZ,
      last_used_at TIMESTAMPTZ,
      created_by_id UUID REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS payments (
      id UUID PRIMARY KEY,
      organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      student_id UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      category VARCHAR(64) NOT NULL,
      amount NUMERIC(14,2) NOT NULL,
      paid_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
      currency VARCHAR(10) NOT NULL DEFAULT 'INR',
      status VARCHAR(32) NOT NULL DEFAULT 'Pending',
      due_date DATE,
      razorpay_order_id VARCHAR(120) UNIQUE,
      razorpay_payment_id VARCHAR(120),
      paid_at TIMESTAMPTZ,
      notes TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS invoices (
      id UUID PRIMARY KEY,
      organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      payment_id UUID NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
      student_id UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      invoice_number VARCHAR(64) NOT NULL,
      subtotal NUMERIC(14,2) NOT NULL,
      tax_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
      total_amount NUMERIC(14,2) NOT NULL,
      currency VARCHAR(10) NOT NULL DEFAULT 'INR',
      issued_at TIMESTAMPTZ NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (organization_id, invoice_number)
    );

    CREATE TABLE IF NOT EXISTS refunds (
      id UUID PRIMARY KEY,
      organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      payment_id UUID NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
      amount NUMERIC(14,2) NOT NULL,
      reason TEXT NOT NULL,
      status VARCHAR(32) NOT NULL DEFAULT 'Processed',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS payment_webhook_events (
      id UUID PRIMARY KEY,
      provider VARCHAR(32) NOT NULL DEFAULT 'razorpay',
      event_id VARCHAR(160) NOT NULL UNIQUE,
      event_type VARCHAR(100) NOT NULL,
      payload JSONB NOT NULL,
      processed_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS visa_applications (
      id UUID PRIMARY KEY,
      organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      student_id UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      country VARCHAR(100) NOT NULL,
      visa_type VARCHAR(100) NOT NULL,
      reference_number VARCHAR(120),
      status VARCHAR(64) NOT NULL DEFAULT 'Checklist Pending',
      biometrics_status VARCHAR(64) NOT NULL DEFAULT 'Pending',
      interview_prep_status VARCHAR(64) NOT NULL DEFAULT 'Pending',
      decision VARCHAR(64),
      checklist JSONB NOT NULL DEFAULT '[]'::jsonb,
      travel_checklist JSONB NOT NULL DEFAULT '[]'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS visa_appointments (
      id UUID PRIMARY KEY,
      organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      visa_application_id UUID NOT NULL REFERENCES visa_applications(id) ON DELETE CASCADE,
      appointment_type VARCHAR(64) NOT NULL,
      scheduled_at TIMESTAMPTZ NOT NULL,
      location VARCHAR(255),
      status VARCHAR(32) NOT NULL DEFAULT 'Scheduled',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS tasks (
      id UUID PRIMARY KEY,
      organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      assignee_id UUID REFERENCES employees(id) ON DELETE SET NULL,
      student_id UUID REFERENCES students(id) ON DELETE CASCADE,
      title VARCHAR(255) NOT NULL,
      description TEXT,
      priority VARCHAR(32) NOT NULL DEFAULT 'Medium',
      status VARCHAR(32) NOT NULL DEFAULT 'Open',
      due_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id UUID PRIMARY KEY,
      organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      user_id UUID REFERENCES users(id) ON DELETE CASCADE,
      channel VARCHAR(32) NOT NULL DEFAULT 'in_app',
      title VARCHAR(255) NOT NULL,
      body TEXT NOT NULL,
      dedup_key VARCHAR(160) UNIQUE,
      is_read BOOLEAN NOT NULL DEFAULT FALSE,
      sent_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id UUID PRIMARY KEY,
      organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      actor_id UUID REFERENCES users(id) ON DELETE SET NULL,
      actor_email VARCHAR(255),
      action VARCHAR(120) NOT NULL,
      resource_type VARCHAR(80) NOT NULL,
      resource_id VARCHAR(120),
      ip_address VARCHAR(64),
      metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS ix_audit_logs_org_created ON audit_logs (organization_id, created_at DESC);
  `,
    )
    .execute(db);
}

export async function down(): Promise<void> {
  // Non-destructive policy: never drop core CRM tables on rollback.
}
