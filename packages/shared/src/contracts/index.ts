import { z } from 'zod';
import {
  APPLICATION_PROCESS_TYPES,
  DOCUMENT_RECEIPT_STATUSES,
  INTAKE_STATUSES,
  USER_ROLES,
} from '../enums/index.js';

export const PaginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().optional(),
  sortBy: z.string().trim().optional(),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
});
export type PaginationQuery = z.infer<typeof PaginationQuerySchema>;

export const StudentSummarySchema = z.object({
  id: z.string().uuid(),
  fullName: z.string().min(1),
  email: z.string().email(),
  phone: z.string().min(1),
  intakeStatus: z.enum(INTAKE_STATUSES),
  documentReceiptStatus: z.enum(DOCUMENT_RECEIPT_STATUSES),
  assignedEmployeeId: z.string().uuid().nullable(),
  createdAt: z.string(),
});
export type StudentSummary = z.infer<typeof StudentSummarySchema>;

export const ApplicationSummarySchema = z.object({
  id: z.string().uuid(),
  studentId: z.string().uuid(),
  universityId: z.string().uuid(),
  courseName: z.string().min(1),
  processType: z.enum(APPLICATION_PROCESS_TYPES),
  status: z.string().min(1),
  createdAt: z.string(),
});
export type ApplicationSummary = z.infer<typeof ApplicationSummarySchema>;

export const AuthUserSchema = z.object({
  id: z.string().uuid(),
  email: z.string().email(),
  name: z.string().min(1),
  role: z.enum(USER_ROLES),
});
export type AuthUser = z.infer<typeof AuthUserSchema>;
