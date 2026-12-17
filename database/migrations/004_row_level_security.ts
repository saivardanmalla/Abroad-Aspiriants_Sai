import { sql, type Kysely } from "kysely";

/**
 * Migration 004: PostgreSQL Row-Level Security (RLS) defense-in-depth policies.
 *
 * Policies activate strictly when `app.rls_enforced = 'true'` is set inside a
 * request transaction (`SET LOCAL`), using `app.current_org_id`,
 * `app.is_admin`, and `app.current_employee_id` so connection pools never leak
 * tenant or counselor scope across requests.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql
    .raw(
      `
    ALTER TABLE students ENABLE ROW LEVEL SECURITY;
    ALTER TABLE applications ENABLE ROW LEVEL SECURITY;
    ALTER TABLE documents ENABLE ROW LEVEL SECURITY;
    ALTER TABLE payments ENABLE ROW LEVEL SECURITY;
    ALTER TABLE leads ENABLE ROW LEVEL SECURITY;
    ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
    ALTER TABLE sessions ENABLE ROW LEVEL SECURITY;
    ALTER TABLE document_upload_tokens ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS rls_students_policy ON students;
    CREATE POLICY rls_students_policy ON students
      USING (
        COALESCE(current_setting('app.rls_enforced', true), 'false') <> 'true'
        OR (
          organization_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid
          AND (
            COALESCE(current_setting('app.is_admin', true), 'false') = 'true'
            OR assigned_counselor_id = NULLIF(current_setting('app.current_employee_id', true), '')::uuid
          )
        )
      );

    DROP POLICY IF EXISTS rls_applications_policy ON applications;
    CREATE POLICY rls_applications_policy ON applications
      USING (
        COALESCE(current_setting('app.rls_enforced', true), 'false') <> 'true'
        OR (
          organization_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid
          AND (
            COALESCE(current_setting('app.is_admin', true), 'false') = 'true'
            OR assigned_counselor_id = NULLIF(current_setting('app.current_employee_id', true), '')::uuid
          )
        )
      );

    DROP POLICY IF EXISTS rls_leads_policy ON leads;
    CREATE POLICY rls_leads_policy ON leads
      USING (
        COALESCE(current_setting('app.rls_enforced', true), 'false') <> 'true'
        OR (
          organization_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid
          AND (
            COALESCE(current_setting('app.is_admin', true), 'false') = 'true'
            OR assigned_counselor_id = NULLIF(current_setting('app.current_employee_id', true), '')::uuid
          )
        )
      );

    DROP POLICY IF EXISTS rls_documents_policy ON documents;
    CREATE POLICY rls_documents_policy ON documents
      USING (
        COALESCE(current_setting('app.rls_enforced', true), 'false') <> 'true'
        OR (
          organization_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid
          AND (
            COALESCE(current_setting('app.is_admin', true), 'false') = 'true'
            OR EXISTS (
              SELECT 1 FROM students s
              WHERE s.id = documents.student_id
                AND s.organization_id = documents.organization_id
                AND s.assigned_counselor_id = NULLIF(current_setting('app.current_employee_id', true), '')::uuid
            )
          )
        )
      );

    DROP POLICY IF EXISTS rls_payments_policy ON payments;
    CREATE POLICY rls_payments_policy ON payments
      USING (
        COALESCE(current_setting('app.rls_enforced', true), 'false') <> 'true'
        OR (
          organization_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid
          AND (
            COALESCE(current_setting('app.is_admin', true), 'false') = 'true'
            OR EXISTS (
              SELECT 1 FROM students s
              WHERE s.id = payments.student_id
                AND s.organization_id = payments.organization_id
                AND s.assigned_counselor_id = NULLIF(current_setting('app.current_employee_id', true), '')::uuid
            )
          )
        )
      );

    DROP POLICY IF EXISTS rls_audit_logs_org ON audit_logs;
    CREATE POLICY rls_audit_logs_org ON audit_logs
      USING (
        COALESCE(current_setting('app.rls_enforced', true), 'false') <> 'true'
        OR organization_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid
      );

    DROP POLICY IF EXISTS rls_sessions_org ON sessions;
    CREATE POLICY rls_sessions_org ON sessions
      USING (
        COALESCE(current_setting('app.rls_enforced', true), 'false') <> 'true'
        OR organization_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid
      );

    DROP POLICY IF EXISTS rls_upload_tokens_org ON document_upload_tokens;
    CREATE POLICY rls_upload_tokens_org ON document_upload_tokens
      USING (
        COALESCE(current_setting('app.rls_enforced', true), 'false') <> 'true'
        OR organization_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid
      );
  `,
    )
    .execute(db);
}

export async function down(): Promise<void> {
  // Non-destructive rollback policy.
}
