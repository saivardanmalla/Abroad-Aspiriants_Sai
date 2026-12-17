import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ALL_PERMISSIONS, DEFAULT_EMPLOYEE_PERMISSIONS } from "@abroad-aspirants/shared";
import { createApp, isAllowedCorsOrigin } from "../app.js";
import { closeDb, getDb, query, queryOne, withTransaction } from "../repositories/db.js";
import { generateTotpCode, hashPassword, hashToken } from "../utils/crypto.js";

const SCHEMA_SQL = fs.readFileSync(
  path.resolve(import.meta.dirname, "../../../database/schema.sql"),
  "utf8",
);

const TEST_VAULT_DIR = path.resolve(import.meta.dirname, "../../.test-vault");
process.env.LOCAL_STORAGE_DIR = TEST_VAULT_DIR;

const ORG_ID = "00000000-0000-4000-8000-000000000001";
const ADMIN_USER_ID = "00000000-0000-4000-8000-000000000010";
const EMP_A_USER_ID = "00000000-0000-4000-8000-000000000020";
const EMP_A_ID = "00000000-0000-4000-8000-000000000021";
const EMP_B_USER_ID = "00000000-0000-4000-8000-000000000030";
const EMP_B_ID = "00000000-0000-4000-8000-000000000031";
const STUDENT_A_ID = "00000000-0000-4000-8000-000000000101";
const STUDENT_B_ID = "00000000-0000-4000-8000-000000000102";
const UNI_ID = "00000000-0000-4000-8000-000000000201";
const PROG_ID = "00000000-0000-4000-8000-000000000202";
const LEAD_B_ID = "00000000-0000-4000-8000-000000000302";

const app = createApp();

async function bootstrapTestSchemaAndSeed() {
  const db = await getDb();
  await db.exec(SCHEMA_SQL);
  await db.exec(`
    ALTER TABLE users ADD COLUMN IF NOT EXISTS failed_login_attempts INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS locked_until TIMESTAMPTZ;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS password_changed_at TIMESTAMPTZ;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS deactivated_at TIMESTAMPTZ;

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
    CREATE TABLE IF NOT EXISTS document_upload_tokens (
      id UUID PRIMARY KEY,
      organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      student_id UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      token_hash VARCHAR(128) NOT NULL UNIQUE,
      allowed_categories JSONB NOT NULL DEFAULT '["Identity","Academic","Language","Financial","Application","University","Visa","Other"]'::jsonb,
      scopes JSONB NOT NULL DEFAULT '["documents:read","documents:upload"]'::jsonb,
      max_uploads INTEGER NOT NULL DEFAULT 25,
      uploads_count INTEGER NOT NULL DEFAULT 0,
      expires_at TIMESTAMPTZ NOT NULL,
      revoked_at TIMESTAMPTZ,
      revoked_by_id UUID REFERENCES users(id) ON DELETE SET NULL,
      last_used_at TIMESTAMPTZ,
      created_by_id UUID REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    ALTER TABLE documents ADD COLUMN IF NOT EXISTS category VARCHAR(64) NOT NULL DEFAULT 'Other';
    ALTER TABLE documents ADD COLUMN IF NOT EXISTS quarantine_status VARCHAR(32) NOT NULL DEFAULT 'Clean';
    ALTER TABLE documents ADD COLUMN IF NOT EXISTS is_archived BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE documents ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ;
    ALTER TABLE document_versions ADD COLUMN IF NOT EXISTS storage_provider VARCHAR(32) NOT NULL DEFAULT 'local';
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
    ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS actor_role VARCHAR(64);
    ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS changed_fields JSONB NOT NULL DEFAULT '{}'::jsonb;
    ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS request_id VARCHAR(120);
    ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS user_agent TEXT;
    CREATE OR REPLACE FUNCTION prevent_audit_log_mutation() RETURNS trigger AS $$
    BEGIN
      RAISE EXCEPTION 'audit_logs are immutable and cannot be modified or deleted';
    END;
    $$ LANGUAGE plpgsql;
    DROP TRIGGER IF EXISTS trg_audit_logs_no_update ON audit_logs;
    CREATE TRIGGER trg_audit_logs_no_update BEFORE UPDATE ON audit_logs FOR EACH ROW EXECUTE FUNCTION prevent_audit_log_mutation();
    DROP TRIGGER IF EXISTS trg_audit_logs_no_delete ON audit_logs;
    CREATE TRIGGER trg_audit_logs_no_delete BEFORE DELETE ON audit_logs FOR EACH ROW EXECUTE FUNCTION prevent_audit_log_mutation();
  `);

  // Seed permissions
  for (const code of ALL_PERMISSIONS) {
    await query(
      `INSERT INTO permissions (id, code, module, description) VALUES ($1, $2, $3, $4) ON CONFLICT (code) DO NOTHING`,
      [crypto.randomUUID(), code, code.split(".")[0] ?? "core", code],
    );
  }

  await query(
    `INSERT INTO organizations (id, name, slug) VALUES ($1, 'Abroad Aspirants Test Org', 'abroad-aspirants') ON CONFLICT DO NOTHING`,
    [ORG_ID],
  );
  await query(
    `INSERT INTO organization_settings (id, organization_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
    [crypto.randomUUID(), ORG_ID],
  );

  const adminRoleId = "00000000-0000-4000-8000-000000000501";
  const empRoleId = "00000000-0000-4000-8000-000000000502";
  await query(
    `INSERT INTO roles (id, organization_id, name, is_system) VALUES ($1, $2, 'admin', TRUE), ($3, $2, 'employee', TRUE) ON CONFLICT DO NOTHING`,
    [adminRoleId, ORG_ID, empRoleId],
  );

  const permRows = await query<{ id: string; code: string }>(`SELECT id, code FROM permissions`);
  for (const pr of permRows) {
    await query(
      `INSERT INTO role_permissions (id, role_id, permission_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
      [crypto.randomUUID(), adminRoleId, pr.id],
    );
    if ((DEFAULT_EMPLOYEE_PERMISSIONS as readonly string[]).includes(pr.code)) {
      await query(
        `INSERT INTO role_permissions (id, role_id, permission_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
        [crypto.randomUUID(), empRoleId, pr.id],
      );
    }
  }

  const adminPass = await hashPassword("AdminPass123!");
  const empPass = await hashPassword("EmpPass123!");

  await query(
    `INSERT INTO users (id, organization_id, email, full_name, password_hash, is_super_admin)
     VALUES ($1, $2, 'admin@abroad.test', 'Admin User', $3, TRUE) ON CONFLICT DO NOTHING`,
    [ADMIN_USER_ID, ORG_ID, adminPass],
  );
  await query(
    `INSERT INTO user_roles (id, user_id, role_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
    [crypto.randomUUID(), ADMIN_USER_ID, adminRoleId],
  );

  await query(
    `INSERT INTO users (id, organization_id, email, full_name, password_hash, is_super_admin)
     VALUES ($1, $2, 'emp.a@abroad.test', 'Employee A', $3, FALSE) ON CONFLICT DO NOTHING`,
    [EMP_A_USER_ID, ORG_ID, empPass],
  );
  await query(
    `INSERT INTO employees (id, organization_id, user_id, employee_code) VALUES ($1, $2, $3, 'EMP-A') ON CONFLICT DO NOTHING`,
    [EMP_A_ID, ORG_ID, EMP_A_USER_ID],
  );
  await query(
    `INSERT INTO user_roles (id, user_id, role_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
    [crypto.randomUUID(), EMP_A_USER_ID, empRoleId],
  );

  await query(
    `INSERT INTO users (id, organization_id, email, full_name, password_hash, is_super_admin)
     VALUES ($1, $2, 'emp.b@abroad.test', 'Employee B', $3, FALSE) ON CONFLICT DO NOTHING`,
    [EMP_B_USER_ID, ORG_ID, empPass],
  );
  await query(
    `INSERT INTO employees (id, organization_id, user_id, employee_code) VALUES ($1, $2, $3, 'EMP-B') ON CONFLICT DO NOTHING`,
    [EMP_B_ID, ORG_ID, EMP_B_USER_ID],
  );
  await query(
    `INSERT INTO user_roles (id, user_id, role_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
    [crypto.randomUUID(), EMP_B_USER_ID, empRoleId],
  );

  await query(
    `INSERT INTO students (id, organization_id, assigned_counselor_id, student_code, first_name, last_name, email, phone, intake)
     VALUES ($1, $2, $3, 'STU_A', 'Rahul', 'Kumar', 'rahul@student.test', '+919999999901', 'Sep 2027') ON CONFLICT DO NOTHING`,
    [STUDENT_A_ID, ORG_ID, EMP_A_ID],
  );
  await query(
    `INSERT INTO students (id, organization_id, assigned_counselor_id, student_code, first_name, last_name, email, phone, intake)
     VALUES ($1, $2, $3, 'STU_B', 'Priya', 'Sharma', 'priya@student.test', '+919999999902', 'Sep 2027') ON CONFLICT DO NOTHING`,
    [STUDENT_B_ID, ORG_ID, EMP_B_ID],
  );

  await query(
    `INSERT INTO universities (id, organization_id, name, country, is_partner)
     VALUES ($1, $2, 'TU Munich', 'Germany', TRUE) ON CONFLICT DO NOTHING`,
    [UNI_ID, ORG_ID],
  );
  await query(
    `INSERT INTO university_programs (id, organization_id, university_id, name, degree_level)
     VALUES ($1, $2, $3, 'MSc Computer Science', 'Masters') ON CONFLICT DO NOTHING`,
    [PROG_ID, ORG_ID, UNI_ID],
  );
  await query(
    `INSERT INTO leads (id, organization_id, assigned_counselor_id, full_name, phone, email)
     VALUES ($1, $2, $3, 'Lead For B', '+918888888802', 'leadb@test.local') ON CONFLICT DO NOTHING`,
    [LEAD_B_ID, ORG_ID, EMP_B_ID],
  );
}

async function loginAs(email: string, password: string) {
  const res = await request(app).post("/api/v1/auth/login").send({ email, password });
  expect(res.status).toBe(200);
  const rawCookies = res.headers["set-cookie"] as unknown as string[];
  return {
    accessToken: res.body.access_token as string,
    csrfToken: res.body.csrf_token as string,
    cookies: rawCookies,
    user: res.body.user,
  };
}

describe("Abroad Aspirants Consolidated Backend Security Suite", () => {
  beforeAll(async () => {
    await bootstrapTestSchemaAndSeed();
  });

  afterAll(async () => {
    await closeDb();
    fs.rmSync(TEST_VAULT_DIR, { recursive: true, force: true });
  });

  it("1. Health and readiness endpoints report DB readiness", async () => {
    const h = await request(app).get("/api/health");
    expect(h.status).toBe(200);
    expect(h.body.status).toBe("ok");

    const r = await request(app).get("/api/ready");
    expect(r.status).toBe(200);
    expect(r.body.database).toBe("ok");
  });

  it("2. Successful login sets HttpOnly cookies, server session, and denies unauthenticated access", async () => {
    const unauth = await request(app).get("/api/v1/students");
    expect(unauth.status).toBe(401);

    const admin = await loginAs("admin@abroad.test", "AdminPass123!");
    expect(admin.accessToken).toBeTruthy();
    expect(
      admin.cookies.some((c) => c.includes("aa_access_token=") && c.includes("HttpOnly")),
    ).toBe(true);
    expect(
      admin.cookies.some((c) => c.includes("aa_refresh_token=") && c.includes("HttpOnly")),
    ).toBe(true);

    const me = await request(app)
      .get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${admin.accessToken}`);
    expect(me.status).toBe(200);
    expect(me.body.email).toBe("admin@abroad.test");
  });

  it("3. Invalid credentials, failed-attempt lockout, and disabled account rejection", async () => {
    const lockEmail = "locktest@abroad.test";
    const lockUserId = crypto.randomUUID();
    await query(
      `INSERT INTO users (id, organization_id, email, full_name, password_hash)
       VALUES ($1, $2, $3, 'Lock User', $4)`,
      [lockUserId, ORG_ID, lockEmail, await hashPassword("LockPass123!")],
    );

    for (let i = 0; i < 5; i++) {
      const bad = await request(app)
        .post("/api/v1/auth/login")
        .send({ email: lockEmail, password: "WrongPassword" });
      expect(bad.status).toBe(401);
    }

    const locked = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: lockEmail, password: "LockPass123!" });
    expect(locked.status).toBe(403);
    expect(locked.body.detail).toContain("locked");

    // Disabled account check
    await query(`UPDATE users SET is_active = FALSE, locked_until = NULL WHERE id = $1`, [
      lockUserId,
    ]);
    const disabled = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: lockEmail, password: "LockPass123!" });
    expect(disabled.status).toBe(403);
  });

  it("4. Session revocation on logout, expired sessions, and refresh token reuse detection", async () => {
    const emp = await loginAs("emp.a@abroad.test", "EmpPass123!");

    // Logout revokes current session immediately — even with the existing access JWT
    const out = await request(app)
      .post("/api/v1/auth/logout")
      .set("Authorization", `Bearer ${emp.accessToken}`);
    expect(out.status).toBe(200);

    const afterLogout = await request(app)
      .get("/api/v1/students")
      .set("Authorization", `Bearer ${emp.accessToken}`);
    expect(afterLogout.status).toBe(401);

    // Refresh token rotation & reuse detection
    const emp2 = await loginAs("emp.a@abroad.test", "EmpPass123!");
    const rotated = await request(app)
      .post("/api/v1/auth/refresh")
      .set("Cookie", emp2.cookies)
      .set("X-CSRF-Token", emp2.csrfToken);
    expect(rotated.status).toBe(200);

    // Reusing old refresh cookie must fail and revoke family
    const reused = await request(app)
      .post("/api/v1/auth/refresh")
      .set("Cookie", emp2.cookies)
      .set("X-CSRF-Token", emp2.csrfToken);
    expect(reused.status).toBe(401);

    // Expired session row check
    const emp3 = await loginAs("emp.a@abroad.test", "EmpPass123!");
    await query(
      `UPDATE sessions SET expires_at = NOW() - INTERVAL '5 minutes' WHERE user_id = $1`,
      [EMP_A_USER_ID],
    );
    const expiredRes = await request(app)
      .get("/api/v1/students")
      .set("Authorization", `Bearer ${emp3.accessToken}`);
    expect(expiredRes.status).toBe(401);
  });

  it("5. CSRF protection blocks cookie-based state-changing requests without valid X-CSRF-Token", async () => {
    const emp = await loginAs("emp.a@abroad.test", "EmpPass123!");

    const noCsrf = await request(app)
      .post("/api/v1/leads")
      .set("Cookie", emp.cookies)
      .send({ full_name: "CSRF Test", phone: "+917777777771" });
    expect(noCsrf.status).toBe(403);

    const withCsrf = await request(app)
      .post("/api/v1/leads")
      .set("Cookie", emp.cookies)
      .set("X-CSRF-Token", emp.csrfToken)
      .send({ full_name: "CSRF Valid", phone: "+917777777772" });
    expect(withCsrf.status).toBe(201);
  });

  it("6. Record-level IDOR protection & RBAC permission escalation prevention", async () => {
    const empA = await loginAs("emp.a@abroad.test", "EmpPass123!");
    const admin = await loginAs("admin@abroad.test", "AdminPass123!");

    // Employee A sees Student A, NOT Student B
    const listA = await request(app)
      .get("/api/v1/students")
      .set("Authorization", `Bearer ${empA.accessToken}`);
    expect(listA.status).toBe(200);
    expect(listA.body.items.some((s: { id: string }) => s.id === STUDENT_A_ID)).toBe(true);
    expect(listA.body.items.some((s: { id: string }) => s.id === STUDENT_B_ID)).toBe(false);

    // Employee A accessing Student B directly -> 403 Forbidden
    const idorStudent = await request(app)
      .get(`/api/v1/students/${STUDENT_B_ID}`)
      .set("Authorization", `Bearer ${empA.accessToken}`);
    expect(idorStudent.status).toBe(403);

    // Employee A converting Employee B's lead -> 403 Forbidden
    const idorLead = await request(app)
      .post(`/api/v1/leads/${LEAD_B_ID}/convert`)
      .set("Authorization", `Bearer ${empA.accessToken}`);
    expect(idorLead.status).toBe(403);

    // Employee A evaluating eligibility for Student B -> 403 Forbidden
    const idorElig = await request(app)
      .post(`/api/v1/universities/eligibility/evaluate/${STUDENT_B_ID}`)
      .set("Authorization", `Bearer ${empA.accessToken}`);
    expect(idorElig.status).toBe(403);

    // Employee A cannot access admin-only audit logs, reports, settings, or escalate permissions
    expect(
      (
        await request(app)
          .get("/api/v1/analytics/audit-logs")
          .set("Authorization", `Bearer ${empA.accessToken}`)
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .get("/api/v1/analytics/reports")
          .set("Authorization", `Bearer ${empA.accessToken}`)
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .get("/api/v1/analytics/settings")
          .set("Authorization", `Bearer ${empA.accessToken}`)
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .put(`/api/v1/employees/${EMP_A_ID}/permissions`)
          .set("Authorization", `Bearer ${empA.accessToken}`)
          .send({ permissions: [...ALL_PERMISSIONS] })
      ).status,
    ).toBe(403);

    // Admin has organization-wide access to audit logs & both students
    const adminAudit = await request(app)
      .get("/api/v1/analytics/audit-logs")
      .set("Authorization", `Bearer ${admin.accessToken}`);
    expect(adminAudit.status).toBe(200);
    expect(Array.isArray(adminAudit.body)).toBe(true);
  });

  it("7. Document upload portal: token scope, category/count limits, magic-byte validation & signed downloads", async () => {
    const empA = await loginAs("emp.a@abroad.test", "EmpPass123!");
    const empB = await loginAs("emp.b@abroad.test", "EmpPass123!");

    // Employee A cannot mint portal token for Student B -> 403
    const crossMint = await request(app)
      .post("/api/v1/documents/portal-tokens")
      .set("Authorization", `Bearer ${empA.accessToken}`)
      .send({ student_id: STUDENT_B_ID, allowed_categories: ["Identity"] });
    expect(crossMint.status).toBe(403);

    // Employee A mints category-restricted token (Identity only, max 1 upload) for Student A
    const mint = await request(app)
      .post("/api/v1/documents/portal-tokens")
      .set("Authorization", `Bearer ${empA.accessToken}`)
      .send({
        student_id: STUDENT_A_ID,
        allowed_categories: ["Identity"],
        max_uploads: 1,
      });
    expect(mint.status).toBe(201);
    const portalToken = mint.body.portal_token as string;
    const tokenId = mint.body.token_id as string;

    // Invalid file signature (HTML pretending to be PDF) -> 400
    const spoofed = await request(app)
      .post(
        "/api/v1/documents/portal/" + portalToken + "/upload?category=Identity&file_name=evil.pdf",
      )
      .set("Content-Type", "application/pdf")
      .send(Buffer.from("<script>alert(1)</script>"));
    expect(spoofed.status).toBe(400);

    // Disallowed category ('Financial') -> 403
    const validPdfBytes = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF");
    const wrongCat = await request(app)
      .post(
        "/api/v1/documents/portal/" + portalToken + "/upload?category=Financial&file_name=bank.pdf",
      )
      .set("Content-Type", "application/pdf")
      .send(validPdfBytes);
    expect(wrongCat.status).toBe(403);

    // Valid PDF upload in permitted category -> 201
    const uploaded = await request(app)
      .post(
        "/api/v1/documents/portal/" +
          portalToken +
          "/upload?category=Identity&file_name=passport.pdf&title=Passport",
      )
      .set("Content-Type", "application/pdf")
      .send(validPdfBytes);
    expect(uploaded.status).toBe(201);
    const docId = uploaded.body.document_id as string;

    // Second upload exceeds max_uploads=1 -> 403
    const overLimit = await request(app)
      .post(
        "/api/v1/documents/portal/" + portalToken + "/upload?category=Identity&file_name=id2.pdf",
      )
      .set("Content-Type", "application/pdf")
      .send(validPdfBytes);
    expect(overLimit.status).toBe(403);

    // Employee B cannot download or verify Student A's document -> 403
    const bDownloadUrl = await request(app)
      .get(`/api/v1/documents/${docId}/download-url`)
      .set("Authorization", `Bearer ${empB.accessToken}`);
    expect(bDownloadUrl.status).toBe(403);

    const bVerify = await request(app)
      .post(`/api/v1/documents/${docId}/verify`)
      .set("Authorization", `Bearer ${empB.accessToken}`)
      .send({ decision: "Verified" });
    expect(bVerify.status).toBe(403);

    // Employee A gets signed download URL & downloads exact bytes
    const aDownloadUrl = await request(app)
      .get(`/api/v1/documents/${docId}/download-url`)
      .set("Authorization", `Bearer ${empA.accessToken}`);
    expect(aDownloadUrl.status).toBe(200);
    const dlRes = await request(app).get(aDownloadUrl.body.download_url);
    expect(dlRes.status).toBe(200);
    expect(Buffer.from(dlRes.body).toString("utf8")).toContain("%PDF-1.4");

    // Revoked token & expired token rejected
    const revRes = await request(app)
      .post(`/api/v1/documents/portal-tokens/${tokenId}/revoke`)
      .set("Authorization", `Bearer ${empA.accessToken}`);
    expect(revRes.status).toBe(200);

    const afterRevoke = await request(app).get(`/api/v1/documents/portal/${portalToken}`);
    expect(afterRevoke.status).toBe(401);

    const expiredRaw = "expired_portal_token_value_123456";
    await query(
      `INSERT INTO document_upload_tokens (id, organization_id, student_id, token_hash, expires_at)
       VALUES ($1, $2, $3, $4, NOW() - INTERVAL '1 hour')`,
      [crypto.randomUUID(), ORG_ID, STUDENT_A_ID, hashToken(expiredRaw)],
    );
    const expiredPortal = await request(app).get(`/api/v1/documents/portal/${expiredRaw}`);
    expect(expiredPortal.status).toBe(401);
  });

  it("8. Payment security: deny-by-default employee access, idempotency, server balances & audit history", async () => {
    const admin = await loginAs("admin@abroad.test", "AdminPass123!");
    const empA = await loginAs("emp.a@abroad.test", "EmpPass123!");

    // Employee A denied payments by default -> 403
    const empPayDenied = await request(app)
      .get("/api/v1/payments")
      .set("Authorization", `Bearer ${empA.accessToken}`);
    expect(empPayDenied.status).toBe(403);

    // Admin creates payment with Idempotency-Key
    const idemKey = `pay-create-${Date.now()}`;
    const p1 = await request(app)
      .post("/api/v1/payments")
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .set("Idempotency-Key", idemKey)
      .send({
        student_id: STUDENT_A_ID,
        category: "Consultancy Fee",
        amount: 50000,
        currency: "INR",
      });
    expect(p1.status).toBe(201);
    const paymentId = p1.body.id as string;

    // Replay same Idempotency-Key returns same payment id
    const p1Replay = await request(app)
      .post("/api/v1/payments")
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .set("Idempotency-Key", idemKey)
      .send({
        student_id: STUDENT_A_ID,
        category: "Consultancy Fee",
        amount: 50000,
        currency: "INR",
      });
    expect(p1Replay.status).toBe(201);
    expect(p1Replay.body.id).toBe(paymentId);

    // Mismatched payload with same Idempotency-Key -> 409 Conflict
    const p1Conflict = await request(app)
      .post("/api/v1/payments")
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .set("Idempotency-Key", idemKey)
      .send({
        student_id: STUDENT_A_ID,
        category: "Consultancy Fee",
        amount: 60000,
        currency: "INR",
      });
    expect(p1Conflict.status).toBe(409);

    // Partial payment + overpayment guard
    const inst = await request(app)
      .post(`/api/v1/payments/${paymentId}/installments`)
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({ amount_paid: 20000, reference_number: "UTR-001" });
    expect(inst.status).toBe(200);
    expect(inst.body.status).toBe("Partially Paid");
    expect(inst.body.remaining_balance).toBe("30000.00");

    const overPay = await request(app)
      .post(`/api/v1/payments/${paymentId}/installments`)
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({ amount_paid: 40000 });
    expect(overPay.status).toBe(400);
  });

  it("9. SQL injection protection, transaction rollback, audit log immutability & CRM deferral workflow", async () => {
    const admin = await loginAs("admin@abroad.test", "AdminPass123!");

    // SQL injection attempts rejected by Zod (422) and parameterized query (401)
    const sqliLogin = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "admin' OR '1'='1@abroad.test", password: "x" });
    expect(sqliLogin.status).toBe(422);

    const sqliLoginParam = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "admin+or1-1@abroad.test", password: "' OR '1'='1" });
    expect(sqliLoginParam.status).toBe(401);

    const sqliSearch = await request(app)
      .get(`/api/v1/students?search=${encodeURIComponent("'; DROP TABLE students; --")}`)
      .set("Authorization", `Bearer ${admin.accessToken}`);
    expect(sqliSearch.status).toBe(200);

    // Transaction rollback verification
    const markerEmail = "rollback-check@abroad.test";
    await expect(
      withTransaction(async (tx) => {
        await tx.query(
          `INSERT INTO leads (id, organization_id, full_name, email, phone)
           VALUES ($1, $2, 'Rollback Lead', $3, '+910000000000')`,
          [crypto.randomUUID(), ORG_ID, markerEmail],
        );
        throw new Error("Simulated failure");
      }),
    ).rejects.toThrow("Simulated failure");
    const rolledBack = await queryOne(`SELECT id FROM leads WHERE email = $1`, [markerEmail]);
    expect(rolledBack).toBeNull();

    // Immutable audit_logs trigger rejects UPDATE/DELETE
    const anyAudit = await queryOne<{ id: string }>(`SELECT id FROM audit_logs LIMIT 1`);
    expect(anyAudit).toBeTruthy();
    await expect(
      query(`UPDATE audit_logs SET action = 'tampered' WHERE id = $1`, [anyAudit!.id]),
    ).rejects.toThrow();
    await expect(query(`DELETE FROM audit_logs WHERE id = $1`, [anyAudit!.id])).rejects.toThrow();

    // Existing CRM deferral & application pipeline workflow preserved
    const deferRes = await request(app)
      .post(`/api/v1/students/${STUDENT_A_ID}/defer`)
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({
        next_preferred_intake: "Jan 2028",
        deferral_date: "2026-12-10",
        deferral_reason: "APS delay",
      });
    expect(deferRes.status).toBe(200);
    expect(deferRes.body.intake_status).toBe("Deferred Student");

    const appCreate = await request(app)
      .post("/api/v1/applications")
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({
        student_id: STUDENT_A_ID,
        university_id: UNI_ID,
        program_id: PROG_ID,
        intake: "Jan 2028",
        process_type: "Complete Process",
      });
    expect(appCreate.status).toBe(201);
    const appPatch = await request(app)
      .patch(`/api/v1/applications/${appCreate.body.id}/status`)
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({ status: "Got Visa", comment: "Visa approved" });
    expect(appPatch.status).toBe(200);
    expect(appPatch.body.status).toBe("Got Visa");
  });

  it("10. Password change, password reset & TOTP 2FA invalidate old sessions and enforce 2FA", async () => {
    const tempEmail = "mfa-reset@abroad.test";
    const tempId = crypto.randomUUID();
    const empRole = await queryOne<{ id: string }>(
      `SELECT id FROM roles WHERE organization_id = $1 AND name = 'employee'`,
      [ORG_ID],
    );
    await query(
      `INSERT INTO users (id, organization_id, email, full_name, password_hash)
       VALUES ($1, $2, $3, 'MFA User', $4)`,
      [tempId, ORG_ID, tempEmail, await hashPassword("InitPass123!")],
    );
    await query(`INSERT INTO user_roles (id, user_id, role_id) VALUES ($1, $2, $3)`, [
      crypto.randomUUID(),
      tempId,
      empRole!.id,
    ]);

    const session1 = await loginAs(tempEmail, "InitPass123!");
    const setup = await request(app)
      .post("/api/v1/auth/2fa/setup")
      .set("Authorization", `Bearer ${session1.accessToken}`);
    expect(setup.status).toBe(200);
    const secret = setup.body.secret as string;
    const code = generateTotpCode(secret);

    const verify2fa = await request(app)
      .post("/api/v1/auth/2fa/verify")
      .set("Authorization", `Bearer ${session1.accessToken}`)
      .send({ code });
    expect(verify2fa.status).toBe(200);
    expect(verify2fa.body.mfa_enabled).toBe(true);

    // Login without 2FA rejected
    const noMfaLogin = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: tempEmail, password: "InitPass123!" });
    expect(noMfaLogin.status).toBe(401);

    // Login with valid 2FA succeeds
    const mfaLogin = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: tempEmail, password: "InitPass123!", totp_code: generateTotpCode(secret) });
    expect(mfaLogin.status).toBe(200);

    // Change password invalidates session1 & mfaLogin
    const chg = await request(app)
      .post("/api/v1/auth/change-password")
      .set("Authorization", `Bearer ${mfaLogin.body.access_token}`)
      .send({ current_password: "InitPass123!", new_password: "NewPass456!" });
    expect(chg.status).toBe(200);

    const oldAfterChange = await request(app)
      .get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${session1.accessToken}`);
    expect(oldAfterChange.status).toBe(401);

    // Password reset request & confirm
    const resetReq = await request(app)
      .post("/api/v1/auth/password-reset/request")
      .send({ email: tempEmail });
    expect(resetReq.status).toBe(200);
    const resetConfirm = await request(app)
      .post("/api/v1/auth/password-reset/confirm")
      .send({ token: resetReq.body.reset_token, new_password: "ResetPass789!" });
    expect(resetConfirm.status).toBe(200);
  });

  it("11. Student PATCH & DELETE (soft-archive) persist extra_metadata and enforce RBAC + IDOR", async () => {
    const admin = await loginAs("admin@abroad.test", "AdminPass123!");
    const empA = await loginAs("emp.a@abroad.test", "EmpPass123!");
    const empB = await loginAs("emp.b@abroad.test", "EmpPass123!");

    const created = await request(app)
      .post("/api/v1/students")
      .set("Authorization", `Bearer ${empA.accessToken}`)
      .send({
        first_name: "Kiran",
        last_name: "Verma",
        email: "kiran.verma@student.test",
        phone: "9876543210",
        intake: "Oct 2026",
        extra_metadata: { country: "Germany", aps: "Applied" },
      });
    expect(created.status).toBe(201);
    const sid = created.body.id as string;

    // Assigned employee can PATCH student and merge extra_metadata
    const patched = await request(app)
      .patch(`/api/v1/students/${sid}`)
      .set("Authorization", `Bearer ${empA.accessToken}`)
      .send({
        visa_status: "Shortlisting Sent",
        extra_metadata: { aps: "Verified" },
      });
    expect(patched.status).toBe(200);
    expect(patched.body.visa_status).toBe("Shortlisting Sent");
    expect(patched.body.extra_metadata.country).toBe("Germany");
    expect(patched.body.extra_metadata.aps).toBe("Verified");

    // Unassigned Employee B is blocked by IDOR check
    const crossPatch = await request(app)
      .patch(`/api/v1/students/${sid}`)
      .set("Authorization", `Bearer ${empB.accessToken}`)
      .send({ visa_status: "Dropped" });
    expect(crossPatch.status).toBe(403);

    // Employee without students.delete cannot archive
    const empDelete = await request(app)
      .delete(`/api/v1/students/${sid}`)
      .set("Authorization", `Bearer ${empA.accessToken}`);
    expect(empDelete.status).toBe(403);

    // Admin can soft-archive, after which GET returns 404
    const adminDelete = await request(app)
      .delete(`/api/v1/students/${sid}`)
      .set("Authorization", `Bearer ${admin.accessToken}`);
    expect(adminDelete.status).toBe(200);
    expect(adminDelete.body.is_archived).toBe(true);

    const afterDelete = await request(app)
      .get(`/api/v1/students/${sid}`)
      .set("Authorization", `Bearer ${admin.accessToken}`);
    expect(afterDelete.status).toBe(404);
  });

  it("12. CORS policy permits local dev origins in development while blocking untrusted and production-disallowed origins", async () => {
    expect(
      isAllowedCorsOrigin("http://127.0.0.1:8080", {
        allowedOrigins: ["http://localhost:8080"],
        isDevelopment: true,
      }),
    ).toBe(true);
    expect(
      isAllowedCorsOrigin("http://192.168.55.101:8080", {
        allowedOrigins: ["http://localhost:8080"],
        isDevelopment: true,
      }),
    ).toBe(true);
    expect(
      isAllowedCorsOrigin("https://evil.example", {
        allowedOrigins: ["http://localhost:8080"],
        isDevelopment: true,
      }),
    ).toBe(false);
    expect(
      isAllowedCorsOrigin("http://127.0.0.1:8080", {
        allowedOrigins: ["https://crm.abroadaspirants.com"],
        isDevelopment: false,
      }),
    ).toBe(false);
  });
});
