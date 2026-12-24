import type { PermissionCode } from "@abroad-aspirants/shared";

export interface Principal {
  userId: string;
  organizationId: string;
  branchId: string | null;
  email: string;
  fullName: string;
  roles: Set<string>;
  permissions: Set<PermissionCode | string>;
  sessionId: string;
  employeeId: string | null;
  isAdmin: boolean;
  isCounselorOnly: boolean;
}

export interface PortalTokenContext {
  id: string;
  organizationId: string;
  studentId: string;
  allowedCategories: string[];
  scopes: string[];
  maxUploads: number;
  uploadsCount: number;
  expiresAt?: string;
}

/* eslint-disable @typescript-eslint/no-namespace */
declare global {
  namespace Express {
    interface Request {
      requestId?: string;
      principal?: Principal;
      portalToken?: PortalTokenContext;
    }
  }
}
/* eslint-enable @typescript-eslint/no-namespace */
