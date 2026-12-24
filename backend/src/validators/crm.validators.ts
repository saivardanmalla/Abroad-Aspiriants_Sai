import { DOCUMENT_CATEGORIES } from "@abroad-aspirants/shared";
import { z } from "zod";

export const createStudentSchema = z.object({
  first_name: z.string().trim().min(1).max(100),
  last_name: z.string().trim().min(1).max(100),
  email: z.string().trim().email(),
  phone: z.string().trim().min(5).max(40),
  intake: z.string().trim().min(2).max(64),
  branch_id: z.string().uuid().optional(),
  assigned_counselor_id: z.string().uuid().optional(),
  notes: z.string().max(4000).optional(),
  extra_metadata: z.record(z.string(), z.unknown()).optional(),
});

export const updateStudentSchema = z
  .object({
    first_name: z.string().trim().min(1).max(100).optional(),
    last_name: z.string().trim().min(1).max(100).optional(),
    email: z.string().trim().email().optional(),
    phone: z.string().trim().min(5).max(40).optional(),
    intake: z.string().trim().min(2).max(64).optional(),
    intake_status: z.enum(["Current Intake Student", "Deferred Student"]).optional(),
    visa_status: z.string().trim().min(1).max(64).optional(),
    notes: z.string().max(4000).nullable().optional(),
    extra_metadata: z.record(z.string(), z.unknown()).optional(),
  })
  .refine((val) => Object.keys(val).length > 0, {
    message: "At least one field must be provided for update",
  });

export const assignStudentSchema = z.object({
  employee_id: z.string().uuid(),
  notes: z.string().max(1000).optional(),
});

export const deferStudentSchema = z.object({
  next_preferred_intake: z.string().trim().min(2).max(64),
  deferral_date: z.string().trim().min(8).max(32),
  deferral_reason: z.string().max(2000).optional(),
});

export const createApplicationSchema = z.object({
  student_id: z.string().uuid(),
  university_id: z.string().uuid(),
  program_id: z.string().uuid().optional(),
  intake: z.string().trim().min(2).max(64),
  process_type: z
    .enum([
      "Complete Process",
      "Admission Process Only",
      "Visa Process Only",
      "Legacy / Unspecified",
    ])
    .default("Complete Process"),
  notes: z.string().max(4000).optional(),
});

export const updateApplicationStatusSchema = z.object({
  status: z.enum([
    "Added newly",
    "New",
    "Submitted",
    "Cancelled",
    "Not possible",
    "NIBS",
    "Shortlisting Sent",
    "Applications Started",
    "Applications on Hold",
    "Offered",
    "Waiting",
    "Deferred",
    "Dropped",
    "Private Registered",
    "Private Shifted",
    "Still Thinking",
    "Got Visa",
    "Draft",
    "Documents Pending",
    "Ready for Submission",
    "Under Review",
    "Conditional Offer",
    "Unconditional Offer",
    "Accepted",
    "Enrollment Completed",
    "Rejected",
    "Withdrawn",
  ]),
  comment: z.string().max(2000).optional(),
});

export const createPortalTokenSchema = z.object({
  student_id: z.string().min(1),
  expires_in_hours: z.number().int().min(1).max(720).default(72),
  allowed_categories: z
    .array(z.enum(DOCUMENT_CATEGORIES))
    .min(1)
    .default([...DOCUMENT_CATEGORIES]),
  scopes: z
    .array(z.enum(["documents:read", "documents:upload"]))
    .min(1)
    .default(["documents:read", "documents:upload"]),
  max_uploads: z.number().int().min(1).max(200).default(25),
});

export const verifyDocumentSchema = z.object({
  decision: z.enum(["Verified", "Rejected", "Resubmission"]),
  notes: z.string().max(2000).optional(),
});

export const createPaymentSchema = z.object({
  student_id: z.string().uuid(),
  category: z.string().trim().min(2).max(64).default("Consultancy Fee"),
  amount: z.coerce.number().positive().max(100_000_000),
  currency: z.string().trim().min(3).max(10).default("INR"),
  notes: z.string().max(2000).optional(),
});

export const recordPaymentInstallmentSchema = z.object({
  amount_paid: z.coerce.number().positive().max(100_000_000),
  reference_number: z.string().trim().min(2).max(120).optional(),
  payment_method: z.string().trim().min(1).max(64).optional(),
  payment_date: z.string().trim().max(40).optional(),
  notes: z.string().max(2000).optional(),
});

export const recordStudentPaymentSchema = z.object({
  student_id: z.string().trim().min(1).max(120),
  total_fee: z.coerce.number().min(0).max(100_000_000).optional(),
  discount: z.coerce.number().min(0).max(100_000_000).optional(),
  amount_paid: z.coerce.number().positive().max(100_000_000),
  payment_method: z.string().trim().min(1).max(64).default("Bank Transfer"),
  payment_date: z.string().trim().max(40).optional(),
  reference_number: z.string().trim().max(120).optional(),
  notes: z.string().max(2000).optional(),
});

export const createRefundSchema = z.object({
  amount: z.coerce.number().positive().max(100_000_000),
  reason: z.string().trim().min(3).max(2000),
});

export const createLeadSchema = z.object({
  full_name: z.string().trim().min(1).max(200),
  email: z.string().trim().email().optional(),
  phone: z.string().trim().min(5).max(40),
  source: z.string().trim().min(1).max(64).default("Direct Inquiry"),
  priority: z.enum(["High", "Medium", "Low"]).default("Medium"),
  target_country: z.string().trim().max(100).optional(),
  target_intake: z.string().trim().max(64).optional(),
  assigned_counselor_id: z.string().uuid().optional(),
});

export const createUniversitySchema = z.object({
  name: z.string().trim().min(2).max(255),
  country: z.string().trim().min(2).max(100),
  city: z.string().trim().max(100).optional(),
  ranking: z.coerce.number().int().positive().max(10000).optional(),
  ranking_source: z.string().trim().max(100).optional(),
  is_partner: z.boolean().default(false),
  website_url: z.string().url().max(500).optional(),
});

export const createVisaSchema = z.object({
  student_id: z.string().uuid(),
  country: z.string().trim().min(2).max(100),
  visa_type: z.string().trim().min(2).max(100),
  reference_number: z.string().trim().max(120).optional(),
  checklist: z.array(z.unknown()).default([]),
});
