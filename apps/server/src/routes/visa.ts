import crypto from "node:crypto";
import { Router } from "express";
import { query, queryOne } from "../db/client.ts";
import { requireAuth } from "../middleware/auth.ts";

export const visaRouter = Router();
visaRouter.use(requireAuth);

visaRouter.get("/", async (req, res) => {
  const rows = await query(
    `SELECT * FROM visa_applications WHERE organization_id = $1 ORDER BY created_at DESC`,
    [req.principal!.organizationId],
  );
  res.json(rows);
});

visaRouter.post("/", async (req, res) => {
  const p = req.principal!;
  const row = await queryOne(
    `INSERT INTO visa_applications (id, organization_id, student_id, country, visa_type, reference_number, checklist)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb) RETURNING *`,
    [
      crypto.randomUUID(),
      p.organizationId,
      req.body.student_id,
      req.body.country,
      req.body.visa_type,
      req.body.reference_number ?? null,
      JSON.stringify(req.body.checklist ?? []),
    ],
  );
  res.status(201).json(row);
});
