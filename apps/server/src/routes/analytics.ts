import { Router } from "express";
import { query, queryOne } from "../db/client.ts";
import { requireAuth, requireRoles } from "../middleware/auth.ts";

export const analyticsRouter = Router();
analyticsRouter.use(requireAuth);

analyticsRouter.get("/dashboard", async (req, res) => {
  const orgId = req.principal!.organizationId;
  const [students, leads, apps, admissions, visas, docs, rev] = await Promise.all([
    queryOne<{ cnt: string }>(`SELECT COUNT(*)::text AS cnt FROM students WHERE organization_id = $1 AND is_archived = FALSE`, [orgId]),
    queryOne<{ cnt: string }>(`SELECT COUNT(*)::text AS cnt FROM leads WHERE organization_id = $1 AND stage NOT IN ('Converted', 'Closed')`, [orgId]),
    queryOne<{ cnt: string }>(`SELECT COUNT(*)::text AS cnt FROM applications WHERE organization_id = $1 AND status IN ('Draft','Documents Pending','Ready for Submission','Submitted','Under Review')`, [orgId]),
    queryOne<{ cnt: string }>(`SELECT COUNT(*)::text AS cnt FROM applications WHERE organization_id = $1 AND status IN ('Conditional Offer','Unconditional Offer','Accepted','Enrollment Completed')`, [orgId]),
    queryOne<{ cnt: string }>(`SELECT COUNT(*)::text AS cnt FROM visa_applications WHERE organization_id = $1 AND decision = 'Approved'`, [orgId]),
    queryOne<{ cnt: string }>(`SELECT COUNT(*)::text AS cnt FROM documents WHERE organization_id = $1 AND status IN ('Uploaded','Under Review')`, [orgId]),
    queryOne<{ paid: string; billed: string }>(
      `SELECT COALESCE(SUM(paid_amount),0)::text AS paid,
              COALESCE(SUM(CASE WHEN status != 'Refunded' THEN amount ELSE 0 END),0)::text AS billed
       FROM payments WHERE organization_id = $1`,
      [orgId],
    ),
  ]);

  const paid = Number(rev?.paid || 0);
  const billed = Number(rev?.billed || 0);
  res.json({
    total_students: Number(students?.cnt || 0),
    active_leads: Number(leads?.cnt || 0),
    pending_applications: Number(apps?.cnt || 0),
    successful_admissions: Number(admissions?.cnt || 0),
    visa_approvals: Number(visas?.cnt || 0),
    pending_document_verifications: Number(docs?.cnt || 0),
    total_revenue: paid,
    outstanding_payments: Math.max(0, billed - paid),
  });
});

analyticsRouter.get("/audit-logs", requireRoles("admin", "super_admin"), async (req, res) => {
  const rows = await query(
    `SELECT * FROM audit_logs WHERE organization_id = $1 ORDER BY created_at DESC LIMIT 50`,
    [req.principal!.organizationId],
  );
  res.json(rows);
});
