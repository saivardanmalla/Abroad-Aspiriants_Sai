export const USER_ROLES = ['admin', 'employee'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const INTAKE_STATUSES = ['Current Intake', 'Deferred', 'Reactivated'] as const;
export type IntakeStatus = (typeof INTAKE_STATUSES)[number];

export const APPLICATION_PROCESS_TYPES = [
  'Complete Process',
  'Admission Process Only',
  'Visa Process Only',
  'Legacy / Unspecified',
] as const;
export type ApplicationProcessType = (typeof APPLICATION_PROCESS_TYPES)[number];

export const DOCUMENT_RECEIPT_STATUSES = [
  'Pending',
  'Partially Received',
  'Received',
  'Verified',
] as const;
export type DocumentReceiptStatus = (typeof DOCUMENT_RECEIPT_STATUSES)[number];
