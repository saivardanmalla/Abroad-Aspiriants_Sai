import crypto from "node:crypto";
import { Router } from "express";
import { query, queryOne } from "../db/client.ts";
import { requireAuth, requireRoles } from "../middleware/auth.ts";

export const universitiesRouter = Router();
universitiesRouter.use(requireAuth);

universitiesRouter.get("/", async (req, res) => {
  const p = req.principal!;
  const rows = await query(
    `SELECT * FROM universities WHERE organization_id = $1 ORDER BY ranking ASC NULLS LAST`,
    [p.organizationId],
  );
  res.json(rows);
});

universitiesRouter.post("/", requireRoles("admin", "super_admin"), async (req, res) => {
  const p = req.principal!;
  const id = crypto.randomUUID();
  const row = await queryOne(
    `INSERT INTO universities (id, organization_id, name, country, city, ranking, ranking_source, is_partner, website_url)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
    [
      id,
      p.organizationId,
      req.body.name,
      req.body.country,
      req.body.city ?? null,
      req.body.ranking ?? null,
      req.body.ranking_source ?? null,
      Boolean(req.body.is_partner),
      req.body.website_url ?? null,
    ],
  );
  res.status(201).json(row);
});

universitiesRouter.post("/eligibility/evaluate/:studentId", async (req, res) => {
  const p = req.principal!;
  const studentId = String(req.params.studentId);
  const student = await queryOne(
    `SELECT id FROM students WHERE id = $1 AND organization_id = $2`,
    [studentId, p.organizationId],
  );
  if (!student) {
    res.status(404).json({ detail: "Student not found" });
    return;
  }

  const quals = await query<{ cgpa: string | null; backlogs: number }>(
    `SELECT cgpa, backlogs FROM student_qualifications WHERE student_id = $1`,
    [studentId],
  );
  const scores = await query<{ test_type: string; overall_score: string }>(
    `SELECT test_type, overall_score FROM student_test_scores WHERE student_id = $1`,
    [studentId],
  );
  const programs = await query<{
    program_id: string;
    program_name: string;
    university_id: string;
    university_name: string;
    country: string;
    min_cgpa: string | null;
    min_ielts: string | null;
    max_backlogs: number | null;
  }>(
    `SELECT up.id AS program_id, up.name AS program_name, u.id AS university_id, u.name AS university_name, u.country,
            er.min_cgpa, er.min_ielts, er.max_backlogs
     FROM university_programs up
     JOIN universities u ON u.id = up.university_id
     LEFT JOIN eligibility_requirements er ON er.program_id = up.id
     WHERE u.organization_id = $1`,
    [p.organizationId],
  );

  const bestCgpa = quals.reduce((m, q) => (q.cgpa && Number(q.cgpa) > m ? Number(q.cgpa) : m), 0);
  const totalBacklogs = quals.reduce((s, q) => s + Number(q.backlogs || 0), 0);
  const ielts = scores
    .filter((s) => s.test_type.toUpperCase() === "IELTS")
    .reduce((m, s) => Math.max(m, Number(s.overall_score)), 0);

  const recommendations = [];
  for (const prog of programs) {
    let gaps = 0;
    const reasons: string[] = [];
    if (prog.min_cgpa && bestCgpa > 0) {
      if (bestCgpa >= Number(prog.min_cgpa)) reasons.push(`CGPA ${bestCgpa} meets ${prog.min_cgpa}`);
      else {
        gaps++;
        reasons.push(`CGPA ${bestCgpa} below ${prog.min_cgpa}`);
      }
    }
    if (prog.min_ielts && ielts > 0) {
      if (ielts >= Number(prog.min_ielts)) reasons.push(`IELTS ${ielts} meets ${prog.min_ielts}`);
      else {
        gaps++;
        reasons.push(`IELTS ${ielts} below ${prog.min_ielts}`);
      }
    }
    if (prog.max_backlogs !== null && totalBacklogs > prog.max_backlogs) {
      gaps++;
      reasons.push(`Backlogs (${totalBacklogs}) exceed ${prog.max_backlogs}`);
    }
    if (gaps > 1) continue;
    const category = gaps === 1 ? "Ambitious" : bestCgpa >= Number(prog.min_cgpa || 0) + 0.5 ? "Safe" : "Moderate";
    recommendations.push({
      university_id: prog.university_id,
      university_name: prog.university_name,
      country: prog.country,
      program_id: prog.program_id,
      program_name: prog.program_name,
      category,
      rationale: reasons.join("; ") || "Advisory match; counselor review required.",
    });
  }

  res.json({
    student_id: req.params.studentId,
    advisory_notice: "Rule-based eligibility matching is advisory only and does not guarantee admission.",
    recommendations,
  });
});
