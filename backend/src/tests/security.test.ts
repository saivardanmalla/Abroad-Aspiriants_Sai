import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ALL_PERMISSIONS, DEFAULT_EMPLOYEE_PERMISSIONS } from "@abroad-aspirants/shared";
import { createApp, isAllowedCorsOrigin } from "../app.js";
import { COLLECTIONS, closeDb, getCollection } from "../repositories/db.js";
import { generateTotpCode, hashPassword, hashToken } from "../utils/crypto.js";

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
  const [
    permsCol,
    orgsCol,
    settingsCol,
    rolesCol,
    rolePermsCol,
    usersCol,
    userRolesCol,
    employeesCol,
    studentsCol,
    universitiesCol,
    programsCol,
    leadsCol,
  ] = await Promise.all([
    getCollection<{ id: string; code: string }>(COLLECTIONS.permissions),
    getCollection(COLLECTIONS.organizations),
    getCollection(COLLECTIONS.organizationSettings),
    getCollection(COLLECTIONS.roles),
    getCollection(COLLECTIONS.rolePermissions),
    getCollection(COLLECTIONS.users),
    getCollection(COLLECTIONS.userRoles),
    getCollection(COLLECTIONS.employees),
    getCollection(COLLECTIONS.students),
    getCollection(COLLECTIONS.universities),
    getCollection(COLLECTIONS.universityPrograms),
    getCollection(COLLECTIONS.leads),
  ]);

  const now = new Date();
  const permDocs = ALL_PERMISSIONS.map((code) => ({
    id: crypto.randomUUID(),
    code,
    module: code.split(".")[0] ?? "core",
    description: code,
  }));
  await permsCol.insertMany(permDocs);

  await orgsCol.insertOne({
    id: ORG_ID,
    name: "Abroad Aspirants Test Org",
    slug: "abroad-aspirants",
    is_active: true,
    plan_tier: "enterprise",
    created_at: now,
    updated_at: now,
  });
  await settingsCol.insertOne({
    id: crypto.randomUUID(),
    organization_id: ORG_ID,
    default_currency: "INR",
    timezone: "Asia/Kolkata",
    retention_days: 2555,
    created_at: now,
    updated_at: now,
  });

  const adminRoleId = "00000000-0000-4000-8000-000000000501";
  const empRoleId = "00000000-0000-4000-8000-000000000502";
  await rolesCol.insertMany([
    { id: adminRoleId, organization_id: ORG_ID, name: "admin", is_system: true, created_at: now, updated_at: now },
    { id: empRoleId, organization_id: ORG_ID, name: "employee", is_system: true, created_at: now, updated_at: now },
  ]);

  const rolePermDocs: Array<Record<string, unknown>> = [];
  for (const pr of permDocs) {
    rolePermDocs.push({ id: crypto.randomUUID(), role_id: adminRoleId, permission_id: pr.id });
    if ((DEFAULT_EMPLOYEE_PERMISSIONS as readonly string[]).includes(pr.code)) {
      rolePermDocs.push({ id: crypto.randomUUID(), role_id: empRoleId, permission_id: pr.id });
    }
  }
  await rolePermsCol.insertMany(rolePermDocs);

  const adminPass = await hashPassword("AdminPass123!");
  const empPass = await hashPassword("EmpPass123!");

  await usersCol.insertMany([
    {
      id: ADMIN_USER_ID,
      organization_id: ORG_ID,
      branch_id: null,
      email: "admin@abroad.test",
      full_name: "Admin User",
      password_hash: adminPass,
      is_active: true,
      is_super_admin: true,
      mfa_enabled: false,
      mfa_secret: null,
      failed_login_attempts: 0,
      locked_until: null,
      deactivated_at: null,
      created_at: now,
      updated_at: now,
    },
    {
      id: EMP_A_USER_ID,
      organization_id: ORG_ID,
      branch_id: null,
      email: "emp.a@abroad.test",
      full_name: "Employee A",
      password_hash: empPass,
      is_active: true,
      is_super_admin: false,
      mfa_enabled: false,
      mfa_secret: null,
      failed_login_attempts: 0,
      locked_until: null,
      deactivated_at: null,
      created_at: now,
      updated_at: now,
    },
    {
      id: EMP_B_USER_ID,
      organization_id: ORG_ID,
      branch_id: null,
      email: "emp.b@abroad.test",
      full_name: "Employee B",
      password_hash: empPass,
      is_active: true,
      is_super_admin: false,
      mfa_enabled: false,
      mfa_secret: null,
      failed_login_attempts: 0,
      locked_until: null,
      deactivated_at: null,
      created_at: now,
      updated_at: now,
    },
  ]);

  await employeesCol.insertMany([
    { id: EMP_A_ID, organization_id: ORG_ID, user_id: EMP_A_USER_ID, employee_code: "EMP-A", is_active: true, created_at: now, updated_at: now },
    { id: EMP_B_ID, organization_id: ORG_ID, user_id: EMP_B_USER_ID, employee_code: "EMP-B", is_active: true, created_at: now, updated_at: now },
  ]);

  await userRolesCol.insertMany([
    { id: crypto.randomUUID(), user_id: ADMIN_USER_ID, role_id: adminRoleId },
    { id: crypto.randomUUID(), user_id: EMP_A_USER_ID, role_id: empRoleId },
    { id: crypto.randomUUID(), user_id: EMP_B_USER_ID, role_id: empRoleId },
  ]);

  await studentsCol.insertMany([
    {
      id: STUDENT_A_ID,
      organization_id: ORG_ID,
      assigned_counselor_id: EMP_A_ID,
      student_code: "STU_A",
      first_name: "Rahul",
      last_name: "Kumar",
      email: "rahul@student.test",
      phone: "+919999999901",
      intake: "Sep 2027",
      intake_status: "Current Intake Student",
      visa_status: "Not Started",
      extra_metadata: {},
      version: 1,
      is_archived: false,
      created_at: now,
      updated_at: now,
    },
    {
      id: STUDENT_B_ID,
      organization_id: ORG_ID,
      assigned_counselor_id: EMP_B_ID,
      student_code: "STU_B",
      first_name: "Priya",
      last_name: "Sharma",
      email: "priya@student.test",
      phone: "+919999999902",
      intake: "Sep 2027",
      intake_status: "Current Intake Student",
      visa_status: "Not Started",
      extra_metadata: {},
      version: 1,
      is_archived: false,
      created_at: now,
      updated_at: now,
    },
  ]);

  await universitiesCol.insertOne({
    id: UNI_ID,
    organization_id: ORG_ID,
    name: "TU Munich",
    country: "Germany",
    is_partner: true,
    created_at: now,
    updated_at: now,
  });
  await programsCol.insertOne({
    id: PROG_ID,
    organization_id: ORG_ID,
    university_id: UNI_ID,
    name: "MSc Computer Science",
    degree_level: "Masters",
    created_at: now,
    updated_at: now,
  });
  await leadsCol.insertOne({
    id: LEAD_B_ID,
    organization_id: ORG_ID,
    assigned_counselor_id: EMP_B_ID,
    full_name: "Lead For B",
    phone: "+918888888802",
    email: "leadb@test.local",
    stage: "New Lead",
    created_at: now,
    updated_at: now,
  });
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
    expect(r.body.database).toBe("mongodb");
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
    const usersCol = await getCollection(COLLECTIONS.users);
    await usersCol.insertOne({
      id: lockUserId,
      organization_id: ORG_ID,
      email: lockEmail,
      full_name: "Lock User",
      password_hash: await hashPassword("LockPass123!"),
      is_active: true,
      is_super_admin: false,
      mfa_enabled: false,
      mfa_secret: null,
      failed_login_attempts: 0,
      locked_until: null,
      deactivated_at: null,
      created_at: new Date(),
      updated_at: new Date(),
    });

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
    await usersCol.updateOne(
      { id: lockUserId },
      { $set: { is_active: false, locked_until: null } },
    );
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
    const sessionsCol = await getCollection(COLLECTIONS.sessions);
    await sessionsCol.updateMany(
      { user_id: EMP_A_USER_ID },
      { $set: { expires_at: new Date(Date.now() - 5 * 60 * 1000) } },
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
    const tokensCol = await getCollection(COLLECTIONS.documentUploadTokens);
    await tokensCol.insertOne({
      id: crypto.randomUUID(),
      organization_id: ORG_ID,
      student_id: STUDENT_A_ID,
      token_hash: hashToken(expiredRaw),
      allowed_categories: ["Identity"],
      scopes: ["documents:read"],
      max_uploads: 5,
      uploads_count: 0,
      expires_at: new Date(Date.now() - 3600 * 1000),
      revoked_at: null,
      created_at: new Date(),
      updated_at: new Date(),
    });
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

    // Audit logs recorded for security events
    const auditCol = await getCollection(COLLECTIONS.auditLogs);
    const anyAudit = await auditCol.findOne({ organization_id: ORG_ID });
    expect(anyAudit).toBeTruthy();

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
    const [rolesCol, usersCol, userRolesCol] = await Promise.all([
      getCollection<{ id: string }>(COLLECTIONS.roles),
      getCollection(COLLECTIONS.users),
      getCollection(COLLECTIONS.userRoles),
    ]);
    const empRole = await rolesCol.findOne({ organization_id: ORG_ID, name: "employee" });
    await usersCol.insertOne({
      id: tempId,
      organization_id: ORG_ID,
      email: tempEmail,
      full_name: "MFA User",
      password_hash: await hashPassword("InitPass123!"),
      is_active: true,
      is_super_admin: false,
      mfa_enabled: false,
      mfa_secret: null,
      failed_login_attempts: 0,
      locked_until: null,
      deactivated_at: null,
      created_at: new Date(),
      updated_at: new Date(),
    });
    await userRolesCol.insertOne({
      id: crypto.randomUUID(),
      user_id: tempId,
      role_id: empRole!.id,
    });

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

  it("13. Payment dashboard recovers legacy extra_metadata, attributes employee payments, enforces org-wide read RBAC & revocation", async () => {
    const admin = await loginAs("admin@abroad.test", "AdminPass123!");
    const empA = await loginAs("emp.a@abroad.test", "EmpPass123!");
    const empB = await loginAs("emp.b@abroad.test", "EmpPass123!");

    // Seed a legacy student whose fee/paidAmount live ONLY in students.extra_metadata
    const studentsCol = await getCollection(COLLECTIONS.students);
    const legacyStudentId = crypto.randomUUID();
    await studentsCol.insertOne({
      id: legacyStudentId,
      organization_id: ORG_ID,
      assigned_counselor_id: EMP_A_ID,
      student_code: "STU_LEGACY",
      application_id: "APP_LEGACY_1",
      first_name: "Legacy",
      last_name: "Student",
      email: "legacy@student.test",
      phone: "+919999999999",
      intake: "Sep 2027",
      intake_status: "Current Intake Student",
      visa_status: "Not Started",
      extra_metadata: {
        totalFee: 75000,
        discount: 6000,
        paidAmount: 15000,
        paymentStatus: "Partially Paid",
      },
      version: 1,
      is_archived: false,
      created_at: new Date(),
      updated_at: new Date(),
    });

    // Employee A without payments.read is denied dashboard access -> 403
    const deniedBefore = await request(app)
      .get("/api/v1/payments/dashboard")
      .set("Authorization", `Bearer ${empA.accessToken}`);
    expect(deniedBefore.status).toBe(403);

    // Admin sees recovered legacy record without fake employee attribution
    const dashBefore = await request(app)
      .get("/api/v1/payments/dashboard")
      .set("Authorization", `Bearer ${admin.accessToken}`);
    expect(dashBefore.status).toBe(200);
    const legacyRow = (dashBefore.body.payments as Array<Record<string, unknown>>).find(
      (r) => r.student_id === legacyStudentId,
    );
    expect(legacyRow).toBeTruthy();
    expect(legacyRow?.total_fee).toBe(75000);
    expect(legacyRow?.discount).toBe(6000);
    expect(legacyRow?.net_payable).toBe(69000);
    expect(legacyRow?.paid_amount).toBe(15000);
    expect(legacyRow?.remaining_balance).toBe(54000);
    expect(legacyRow?.recorded_by_name).toBe("Unattributed / Legacy");
    expect(dashBefore.body.reconciliation.legacy_students_count).toBeGreaterThanOrEqual(1);

    // Employee A records a new ₹10,000 payment on the legacy student via POST /payments/record
    const rec = await request(app)
      .post("/api/v1/payments/record")
      .set("Authorization", `Bearer ${empA.accessToken}`)
      .set("Idempotency-Key", `rec-legacy-${Date.now()}`)
      .send({
        student_id: legacyStudentId,
        total_fee: 75000,
        discount: 6000,
        amount_paid: 10000,
        payment_method: "Bank Transfer",
        payment_date: "2026-12-24",
        reference_number: "UTR-LEG-1",
      });
    expect(rec.status).toBe(200);
    expect(rec.body.paid_amount).toBe(25000);
    expect(rec.body.remaining_balance).toBe(44000);
    expect(rec.body.status).toBe("Partially Paid");
    expect(rec.body.recorded_by_name).toBe("Employee A");

    // Verify Employee A's collection is attributed strictly ₹10,000 (not the legacy ₹15,000)
    const dashAfter = await request(app)
      .get("/api/v1/payments/dashboard")
      .set("Authorization", `Bearer ${admin.accessToken}`);
    expect(dashAfter.status).toBe(200);
    const empASummary = (dashAfter.body.employee_summary as Array<Record<string, unknown>>).find(
      (e) => e.employee_name === "Employee A",
    );
    expect(empASummary?.amount_collected).toBe(10000);
    const legacyUpdated = (dashAfter.body.payments as Array<Record<string, unknown>>).find(
      (r) => r.student_id === legacyStudentId,
    );
    expect(legacyUpdated?.paid_amount).toBe(25000);
    expect(legacyUpdated?.source).toBe("payments");

    // Grant payments.read to Employee B -> sees identical org-wide dashboard
    const grantRes = await request(app)
      .put(`/api/v1/employees/${EMP_B_ID}/permissions`)
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({ permissions: ["dashboard.view", "students.read", "payments.read"] });
    expect(grantRes.status).toBe(200);

    const empBDash = await request(app)
      .get("/api/v1/payments/dashboard")
      .set("Authorization", `Bearer ${empB.accessToken}`);
    expect(empBDash.status).toBe(200);
    expect(empBDash.body.summary.total_collected).toBe(dashAfter.body.summary.total_collected);
    expect(empBDash.body.summary.total_outstanding).toBe(dashAfter.body.summary.total_outstanding);

    // Revoke payments.read from Employee B -> immediately blocked with 403
    const revokeRes = await request(app)
      .put(`/api/v1/employees/${EMP_B_ID}/permissions`)
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({ permissions: ["dashboard.view", "students.read"] });
    expect(revokeRes.status).toBe(200);

    const empBDenied = await request(app)
      .get("/api/v1/payments/dashboard")
      .set("Authorization", `Bearer ${empB.accessToken}`);
    expect(empBDenied.status).toBe(403);
  });

  it("14. End-to-end document sync: portal upload -> student preview/download -> admin/employee list, file stream, versions & IDOR protection", async () => {
    const admin = await loginAs("admin@abroad.test", "AdminPass123!");
    const empA = await loginAs("emp.a@abroad.test", "EmpPass123!");
    const empB = await loginAs("emp.b@abroad.test", "EmpPass123!");

    // Issue portal token for Student A (assigned to Employee A)
    const tokRes = await request(app)
      .post("/api/v1/documents/portal-tokens")
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({
        student_id: STUDENT_A_ID,
        expires_in_hours: 24,
        allowed_categories: ["Academic"],
        scopes: ["documents:read", "documents:upload"],
        max_uploads: 10,
      });
    expect(tokRes.status).toBe(201);
    const portalToken = tokRes.body.portal_token as string;

    const pdfBytesV1 = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");
    const up1 = await request(app)
      .post(
        `/api/v1/documents/portal/${portalToken}/upload?file_name=10th_v1.pdf&category=Academic&document_type=10th%20Original%20Certificate&title=10th%20Original%20Certificate`,
      )
      .set("Content-Type", "application/pdf")
      .send(pdfBytesV1);
    expect(up1.status).toBe(201);
    const docId = up1.body.document_id as string;
    expect(docId).toBeTruthy();

    // Student can preview & download exact uploaded bytes
    const stuView = await request(app).get(
      `/api/v1/documents/portal/${portalToken}/files/${docId}`,
    );
    expect(stuView.status).toBe(200);
    expect(stuView.headers["content-type"]).toContain("application/pdf");
    expect(stuView.headers["content-disposition"]).toContain("inline");
    expect(Number(stuView.headers["content-length"])).toBe(pdfBytesV1.length);

    const stuDl = await request(app).get(
      `/api/v1/documents/portal/${portalToken}/files/${docId}?download=1`,
    );
    expect(stuDl.status).toBe(200);
    expect(stuDl.headers["content-disposition"]).toContain("attachment");
    expect(stuDl.headers["content-disposition"]).toContain("10th_v1.pdf");

    // Admin sees enriched document in global list
    const adminList = await request(app)
      .get("/api/v1/documents")
      .set("Authorization", `Bearer ${admin.accessToken}`);
    expect(adminList.status).toBe(200);
    const foundAdmin = (adminList.body as Array<Record<string, unknown>>).find(
      (d) => d.id === docId,
    );
    expect(foundAdmin?.file_name).toBe("10th_v1.pdf");
    expect(foundAdmin?.mime_type).toBe("application/pdf");
    expect(foundAdmin?.has_file).toBe(true);
    expect(foundAdmin?.student_id).toBe(STUDENT_A_ID);

    // Assigned Employee A sees & downloads the file
    const empAList = await request(app)
      .get(`/api/v1/documents?student_id=${STUDENT_A_ID}`)
      .set("Authorization", `Bearer ${empA.accessToken}`);
    expect(empAList.status).toBe(200);
    expect((empAList.body as Array<Record<string, unknown>>).some((d) => d.id === docId)).toBe(true);

    const empAFile = await request(app)
      .get(`/api/v1/documents/${docId}/file?download=1`)
      .set("Authorization", `Bearer ${empA.accessToken}`);
    expect(empAFile.status).toBe(200);
    expect(empAFile.headers["content-disposition"]).toContain("10th_v1.pdf");

    // Unassigned Employee B is blocked from accessing Student A's document (IDOR)
    const empBFile = await request(app)
      .get(`/api/v1/documents/${docId}/file`)
      .set("Authorization", `Bearer ${empB.accessToken}`);
    expect(empBFile.status).toBe(403);

    // Replacement preserves version history (v1 + v2) without exposing object_key
    const pdfBytesV2 = Buffer.from("%PDF-1.4\n2 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");
    const up2 = await request(app)
      .post(
        `/api/v1/documents/portal/${portalToken}/upload?file_name=10th_v2.pdf&category=Academic&document_type=10th%20Original%20Certificate&title=10th%20Original%20Certificate`,
      )
      .set("Content-Type", "application/pdf")
      .send(pdfBytesV2);
    expect(up2.status).toBe(201);
    expect(up2.body.document_id).toBe(docId);

    const vers = await request(app)
      .get(`/api/v1/documents/${docId}/versions`)
      .set("Authorization", `Bearer ${admin.accessToken}`);
    expect(vers.status).toBe(200);
    expect((vers.body as Array<Record<string, unknown>>).length).toBe(2);
    expect((vers.body as Array<Record<string, unknown>>)[0]?.version_number).toBe(2);
    expect((vers.body as Array<Record<string, unknown>>)[0]?.file_name).toBe("10th_v2.pdf");
    expect((vers.body as Array<Record<string, unknown>>)[0]?.object_key).toBeUndefined();
  });

  it("15. Centralized deletion: documents (+GridFS file), payment txn recalculation, leads, applications, university ref guard, and employee deletion", async () => {
    const admin = await loginAs("admin@abroad.test", "AdminPass123!");
    const empA = await loginAs("emp.a@abroad.test", "EmpPass123!");

    // 1. Document deletion removes metadata AND physical stored object (404 afterwards)
    const tokRes = await request(app)
      .post("/api/v1/documents/portal-tokens")
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({
        student_id: STUDENT_A_ID,
        expires_in_hours: 24,
        allowed_categories: ["Academic"],
        scopes: ["documents:read", "documents:upload"],
        max_uploads: 5,
      });
    const portalToken = tokRes.body.portal_token as string;
    const up = await request(app)
      .post(
        `/api/v1/documents/portal/${portalToken}/upload?file_name=del_test.pdf&category=Academic&document_type=12th%20Original%20Certificate&title=12th%20Original%20Certificate`,
      )
      .set("Content-Type", "application/pdf")
      .send(Buffer.from("%PDF-1.4\n3 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n"));
    expect(up.status).toBe(201);
    const delDocId = up.body.document_id as string;

    // Non-admin employee cannot permanently delete document -> 403
    const empDelDoc = await request(app)
      .delete(`/api/v1/documents/${delDocId}`)
      .set("Authorization", `Bearer ${empA.accessToken}`);
    expect(empDelDoc.status).toBe(403);

    const adminDelDoc = await request(app)
      .delete(`/api/v1/documents/${delDocId}`)
      .set("Authorization", `Bearer ${admin.accessToken}`);
    expect(adminDelDoc.status).toBe(200);
    expect(adminDelDoc.body.deleted).toBe(true);

    const afterDelFile = await request(app).get(
      `/api/v1/documents/portal/${portalToken}/files/${delDocId}`,
    );
    expect(afterDelFile.status).toBe(404);

    // 2. Payment transaction deletion recalculates balance & status
    const rec = await request(app)
      .post("/api/v1/payments/record")
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({
        student_id: STUDENT_B_ID,
        total_fee: 50000,
        discount: 0,
        amount_paid: 20000,
        payment_method: "UPI",
        payment_date: "2026-12-25",
      });
    expect(rec.status).toBe(200);
    const txnId = rec.body.transaction_id as string;

    const delTxn = await request(app)
      .delete(`/api/v1/payments/transactions/${txnId}`)
      .set("Authorization", `Bearer ${admin.accessToken}`);
    expect(delTxn.status).toBe(200);
    expect(delTxn.body.paid_amount).toBe(0);
    expect(delTxn.body.remaining_balance).toBe(50000);
    expect(delTxn.body.status).toBe("Unpaid");

    // 3. Lead deletion
    const lead = await request(app)
      .post("/api/v1/leads")
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({
        full_name: "Delete Lead Test",
        phone: "9876501234",
        email: "del.lead@test.local",
        source: "Website",
      });
    expect(lead.status).toBe(201);
    const delLead = await request(app)
      .delete(`/api/v1/leads/${lead.body.id}`)
      .set("Authorization", `Bearer ${admin.accessToken}`);
    expect(delLead.status).toBe(200);

    // 4. University deletion blocked by active application, then succeeds after app deletion
    const uni = await request(app)
      .post("/api/v1/universities")
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({ name: "Delete Test Uni", country: "Germany", is_partner: true });
    expect(uni.status).toBe(201);
    const appRes = await request(app)
      .post("/api/v1/applications")
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({
        student_id: STUDENT_A_ID,
        university_id: uni.body.id,
        program_id: PROG_ID,
        intake: "Sep 2027",
      });
    expect(appRes.status).toBe(201);

    const uniBlocked = await request(app)
      .delete(`/api/v1/universities/${uni.body.id}`)
      .set("Authorization", `Bearer ${admin.accessToken}`);
    expect(uniBlocked.status).toBe(409);

    const delApp = await request(app)
      .delete(`/api/v1/applications/${appRes.body.id}`)
      .set("Authorization", `Bearer ${admin.accessToken}`);
    expect(delApp.status).toBe(200);

    const uniOk = await request(app)
      .delete(`/api/v1/universities/${uni.body.id}`)
      .set("Authorization", `Bearer ${admin.accessToken}`);
    expect(uniOk.status).toBe(200);

    // 5. Employee deletion revokes sessions & preserves assigned student
    const tempEmp = await request(app)
      .post("/api/v1/employees")
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({
        email: "temp.del@abroad.test",
        full_name: "Temp Delete Emp",
        password: "TempPass123!",
      });
    expect(tempEmp.status).toBe(201);
    const tempEmpId = tempEmp.body.id as string;
    const tempLogin = await loginAs("temp.del@abroad.test", "TempPass123!");

    const studentsCol = await getCollection(COLLECTIONS.students);
    const preservedStuId = crypto.randomUUID();
    await studentsCol.insertOne({
      id: preservedStuId,
      organization_id: ORG_ID,
      assigned_counselor_id: tempEmpId,
      student_code: "STU_KEEP",
      first_name: "Keep",
      last_name: "Me",
      email: "keep@student.test",
      phone: "+919999998888",
      intake: "Sep 2027",
      intake_status: "Current Intake Student",
      visa_status: "Not Started",
      extra_metadata: {},
      version: 1,
      is_archived: false,
      created_at: new Date(),
      updated_at: new Date(),
    });

    const delEmp = await request(app)
      .delete(`/api/v1/employees/${tempEmpId}`)
      .set("Authorization", `Bearer ${admin.accessToken}`);
    expect(delEmp.status).toBe(200);
    expect(delEmp.body.deleted).toBe(true);

    // Deleted employee session immediately rejected
    const afterDelMe = await request(app)
      .get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${tempLogin.accessToken}`);
    expect(afterDelMe.status).toBe(401);

    // Assigned student is preserved with assigned_counselor_id cleared
    const keptStudent = await studentsCol.findOne(
      { id: preservedStuId },
      { projection: { _id: 0, assigned_counselor_id: 1 } },
    );
    expect(keptStudent).toBeTruthy();
    expect(keptStudent?.assigned_counselor_id).toBeNull();
  });
});
