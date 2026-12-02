import type { Generated } from 'kysely';

export interface UserTable {
  id: string;
  name: string;
  email: string;
  email_verified: boolean;
  image: string | null;
  role: 'admin' | 'employee';
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface SessionTable {
  id: string;
  expires_at: Date;
  token: string;
  ip_address: string | null;
  user_agent: string | null;
  user_id: string;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface StudentTable {
  id: Generated<string>;
  full_name: string;
  email: string;
  phone: string;
  intake_status: 'Current Intake' | 'Deferred' | 'Reactivated';
  document_receipt_status: 'Pending' | 'Partially Received' | 'Received' | 'Verified';
  assigned_employee_id: string | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface Database {
  user: UserTable;
  session: SessionTable;
  student: StudentTable;
}
