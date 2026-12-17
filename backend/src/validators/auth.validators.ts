import { z } from "zod";

export const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1).max(200),
  organization_slug: z.string().trim().min(1).max(120).optional(),
  totp_code: z
    .string()
    .trim()
    .regex(/^\d{6}$/)
    .optional(),
});

export const changePasswordSchema = z.object({
  current_password: z.string().min(1).max(200),
  new_password: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .max(200)
    .regex(/[A-Z]/, "Password must include an uppercase letter")
    .regex(/[a-z]/, "Password must include a lowercase letter")
    .regex(/[0-9]/, "Password must include a number"),
});

export const passwordResetRequestSchema = z.object({
  email: z.string().trim().email(),
  organization_slug: z.string().trim().min(1).max(120).optional(),
});

export const passwordResetConfirmSchema = z.object({
  token: z.string().min(16).max(256),
  new_password: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .max(200)
    .regex(/[A-Z]/, "Password must include an uppercase letter")
    .regex(/[a-z]/, "Password must include a lowercase letter")
    .regex(/[0-9]/, "Password must include a number"),
});

export const totpVerifySchema = z.object({
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/),
});

export const updateEmployeePermissionsSchema = z.object({
  permissions: z.array(z.string().min(1)).max(100),
});

export const createEmployeeSchema = z.object({
  email: z.string().trim().email(),
  full_name: z.string().trim().min(2).max(200),
  password: z.string().min(8).max(200),
  role: z.enum(["admin", "employee"]).default("employee"),
  department: z.string().trim().min(1).max(100).default("Counseling"),
  designation: z.string().trim().min(1).max(100).default("Counselor"),
  phone: z.string().trim().max(40).optional(),
  permissions: z.array(z.string().min(1)).optional(),
});
