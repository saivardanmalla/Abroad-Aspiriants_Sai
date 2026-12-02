import crypto from "node:crypto";
import { Router } from "express";
import { query, queryOne } from "../db/client.ts";
import { requireAuth, requireRoles } from "../middleware/auth.ts";
import { hashPassword } from "../security.ts";

export const employeesRouter = Router();
employeesRouter.use(requireAuth);

employeesRouter.get("/", async (req, res) => {
  const rows = await query(
    `SELECT e.id, e.user_id, e.employee_code, u.full_name, u.email, e.department, e.designation, e.is_active
     FROM employees e JOIN users u ON u.id = e.user_id
     WHERE e.organization_id = $1`,
    [req.principal!.organizationId],
  );
  res.json(rows);
});

employeesRouter.post("/", requireRoles("admin", "super_admin"), async (req, res) => {
  const p = req.principal!;
  const userId = crypto.randomUUID();
  await query(
    `INSERT INTO users (id, organization_id, branch_id, email, full_name, password_hash)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [userId, p.organizationId, p.branchId, String(req.body.email).toLowerCase(), req.body.full_name, hashPassword(req.body.password)],
  );
  const emp = await queryOne(
    `INSERT INTO employees (id, organization_id, user_id, branch_id, employee_code, department, designation)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
    [
      crypto.randomUUID(),
      p.organizationId,
      userId,
      p.branchId,
      `EMP-${userId.slice(0, 6).toUpperCase()}`,
      req.body.department ?? "Counseling",
      req.body.designation ?? "Counselor",
    ],
  );
  res.status(201).json(emp);
});

employeesRouter.get("/tasks", async (req, res) => {
  const p = req.principal!;
  const rows = p.isCounselorOnly
    ? await query(`SELECT * FROM tasks WHERE organization_id = $1 AND assignee_id = $2 ORDER BY created_at DESC`, [p.organizationId, p.employeeId])
    : await query(`SELECT * FROM tasks WHERE organization_id = $1 ORDER BY created_at DESC`, [p.organizationId]);
  res.json(rows);
});
