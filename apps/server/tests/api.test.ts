import assert from "node:assert/strict";
import crypto from "node:crypto";
import type { Server } from "node:http";
import test, { after, before } from "node:test";

process.env.APP_ENV = "test";
delete process.env.DATABASE_URL;

import { createApp } from "../src/app.ts";
import { ensureSchema, query, resetDbForTest } from "../src/db/client.ts";
import { hashPassword } from "../src/security.ts";

let server: Server;
let baseUrl = "";

async function seed() {
  const orgA = crypto.randomUUID();
  const orgB = crypto.randomUUID();
  await query(`INSERT INTO organizations (id, name, slug) VALUES ($1,'Org Alpha','org-alpha'), ($2,'Org Beta','org-beta')`, [orgA, orgB]);

  const roleAdmin = crypto.randomUUID();
  const roleEmp = crypto.randomUUID();
  await query(`INSERT INTO roles (id, organization_id, name, is_system) VALUES ($1,$3,'admin',TRUE), ($2,$3,'employee',TRUE)`, [roleAdmin, roleEmp, orgA]);

  const adminA = crypto.randomUUID();
  const emp1User = crypto.randomUUID();
  const emp2User = crypto.randomUUID();
  const adminB = crypto.randomUUID();
  const pw = hashPassword("StrongPass123!");

  await query(
    `INSERT INTO users (id, organization_id, email, full_name, password_hash) VALUES
     ($1,$5,'admin@alpha.example.com','Admin Alpha',$6),
     ($2,$5,'emp1@alpha.example.com','Counselor One',$6),
     ($3,$5,'emp2@alpha.example.com','Counselor Two',$6),
     ($4,$7,'admin@beta.example.com','Admin Beta',$6)`,
    [adminA, emp1User, emp2User, adminB, orgA, pw, orgB],
  );
  await query(
    `INSERT INTO user_roles (id, user_id, role_id) VALUES ($1,$2,$3),($4,$5,$6),($7,$8,$6),($9,$10,$3)`,
    [
      crypto.randomUUID(), adminA, roleAdmin,
      crypto.randomUUID(), emp1User, roleEmp,
      crypto.randomUUID(), emp2User,
      crypto.randomUUID(), adminB,
    ],
  );
  const emp1 = crypto.randomUUID();
  const emp2 = crypto.randomUUID();
  await query(
    `INSERT INTO employees (id, organization_id, user_id, employee_code) VALUES ($1,$3,$4,'EMP-001'),($2,$3,$5,'EMP-002')`,
    [emp1, emp2, orgA, emp1User, emp2User],
  );
  return { orgA, orgB, emp1, emp2 };
}

async function login(email: string, orgSlug: string) {
  const res = await fetch(`${baseUrl}/api/v1/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: "StrongPass123!", organization_slug: orgSlug }),
  });
  assert.equal(res.status, 200);
  const cookies = res.headers.getSetCookie();
  const refreshCookie = cookies.find((c) => c.startsWith("aa_refresh_token="))?.split(";")[0] ?? "";
  const data = (await res.json()) as { access_token: string; csrf_token: string; user: { email: string } };
  return { ...data, refreshCookie };
}

before(async () => {
  await ensureSchema();
  const app = createApp();
  await new Promise<void>((resolve) => {
    server = app.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      if (addr && typeof addr === "object") {
        baseUrl = `http://127.0.0.1:${addr.port}`;
      }
      resolve();
    });
  });
});

after(async () => {
  if (server) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  await resetDbForTest();
});

test("health and readiness endpoints return PERN status", async () => {
  const h = await fetch(`${baseUrl}/health`);
  assert.equal(h.status, 200);
  const hj = (await h.json()) as { status: string; stack: string };
  assert.equal(hj.stack, "PERN");

  const r = await fetch(`${baseUrl}/ready`);
  assert.equal(r.status, 200);
});

test("auth refresh rotation and reuse detection + org/counselor isolation + portal & webhook", async () => {
  const seeded = await seed();

  // 1. Refresh rotation & reuse detection
  const adminA = await login("admin@alpha.example.com", "org-alpha");
  const r1 = await fetch(`${baseUrl}/api/v1/auth/refresh`, {
    method: "POST",
    headers: { Cookie: adminA.refreshCookie },
  });
  assert.equal(r1.status, 200);
  const secondRefresh =
    r1.headers.getSetCookie().find((c) => c.startsWith("aa_refresh_token="))?.split(";")[0] ?? "";
  assert.ok(secondRefresh && secondRefresh !== adminA.refreshCookie);

  const reuse = await fetch(`${baseUrl}/api/v1/auth/refresh`, {
    method: "POST",
    headers: { Cookie: adminA.refreshCookie },
  });
  assert.equal(reuse.status, 401);

  const afterReuse = await fetch(`${baseUrl}/api/v1/auth/refresh`, {
    method: "POST",
    headers: { Cookie: secondRefresh },
  });
  assert.equal(afterReuse.status, 401);

  // 2. Org isolation & counselor scoping
  const sRes = await fetch(`${baseUrl}/api/v1/students`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${adminA.access_token}`,
    },
    body: JSON.stringify({
      first_name: "Aarav",
      last_name: "Mehta",
      email: "aarav@student.example.com",
      phone: "+919876543210",
      intake: "Sep 2027",
      assigned_counselor_id: seeded.emp1,
    }),
  });
  assert.equal(sRes.status, 201);
  const student = (await sRes.json()) as { id: string };

  const emp1 = await login("emp1@alpha.example.com", "org-alpha");
  const getEmp1 = await fetch(`${baseUrl}/api/v1/students/${student.id}`, {
    headers: { Authorization: `Bearer ${emp1.access_token}` },
  });
  assert.equal(getEmp1.status, 200);

  const emp2 = await login("emp2@alpha.example.com", "org-alpha");
  const getEmp2 = await fetch(`${baseUrl}/api/v1/students/${student.id}`, {
    headers: { Authorization: `Bearer ${emp2.access_token}` },
  });
  assert.equal(getEmp2.status, 404);

  const adminB = await login("admin@beta.example.com", "org-beta");
  const getBeta = await fetch(`${baseUrl}/api/v1/students/${student.id}`, {
    headers: { Authorization: `Bearer ${adminB.access_token}` },
  });
  assert.equal(getBeta.status, 404);

  // 3. Portal token upload & revocation + Razorpay webhook idempotency
  const tokRes = await fetch(`${baseUrl}/api/v1/documents/portal-tokens`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${adminA.access_token}`,
    },
    body: JSON.stringify({ student_id: student.id, expires_in_hours: 24 }),
  });
  assert.equal(tokRes.status, 201);
  const tok = (await tokRes.json()) as { token_id: string; portal_token: string };

  const upRes = await fetch(
    `${baseUrl}/api/v1/documents/portal/${tok.portal_token}/upload?document_type=Passport&title=Passport`,
    {
      method: "POST",
      headers: { "Content-Type": "application/pdf" },
      body: Buffer.from("%PDF-1.4 test"),
    },
  );
  assert.equal(upRes.status, 200);

  const revRes = await fetch(`${baseUrl}/api/v1/documents/portal-tokens/${tok.token_id}/revoke`, {
    method: "POST",
    headers: { Authorization: `Bearer ${adminA.access_token}` },
  });
  assert.equal(revRes.status, 200);

  const afterRev = await fetch(`${baseUrl}/api/v1/documents/portal/${tok.portal_token}`);
  assert.equal(afterRev.status, 401);

  const payRes = await fetch(`${baseUrl}/api/v1/payments`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${adminA.access_token}`,
    },
    body: JSON.stringify({ student_id: student.id, amount: 25000 }),
  });
  assert.equal(payRes.status, 201);
  const pay = (await payRes.json()) as { razorpay_order_id: string };

  const webhookPayload = JSON.stringify({
    event_id: "evt_pern_001",
    event: "payment.captured",
    payload: { payment: { entity: { id: "pay_pern_1", order_id: pay.razorpay_order_id } } },
  });
  const w1 = await fetch(`${baseUrl}/api/v1/payments/webhooks/razorpay`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: webhookPayload,
  });
  assert.equal(w1.status, 200);
  assert.equal(((await w1.json()) as { status: string }).status, "processed");

  const w2 = await fetch(`${baseUrl}/api/v1/payments/webhooks/razorpay`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: webhookPayload,
  });
  assert.equal(w2.status, 200);
  assert.equal(((await w2.json()) as { status: string }).status, "duplicate_ignored");
});
