-- Migration 0002: Student Intake Status & Application Process Type Schema
-- Safe, idempotent schema extensions for intake deferral lifecycle tracking and application process scopes.

-- 1. Extend "student" table with deferral tracking fields if relational student table exists
DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_tables WHERE schemaname = 'public' AND tablename = 'student') THEN
    ALTER TABLE "student" ADD COLUMN IF NOT EXISTS "intakeStatus" text DEFAULT 'Current Intake Student';
    ALTER TABLE "student" ADD COLUMN IF NOT EXISTS "originalIntake" text;
    ALTER TABLE "student" ADD COLUMN IF NOT EXISTS "deferredFromIntake" text;
    ALTER TABLE "student" ADD COLUMN IF NOT EXISTS "nextPreferredIntake" text;
    ALTER TABLE "student" ADD COLUMN IF NOT EXISTS "deferralDate" text;
    ALTER TABLE "student" ADD COLUMN IF NOT EXISTS "deferralReason" text;
    ALTER TABLE "student" ADD COLUMN IF NOT EXISTS "deferralHistory" jsonb DEFAULT '[]'::jsonb;
  END IF;
END $$;

-- 2. Extend "application" table with processType column if relational application table exists
DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_tables WHERE schemaname = 'public' AND tablename = 'application') THEN
    ALTER TABLE "application" ADD COLUMN IF NOT EXISTS "processType" text;
  END IF;
END $$;

-- 3. Dedicated relational student deferral audit log table
CREATE TABLE IF NOT EXISTS "student_deferral_event" (
  "id" text NOT NULL PRIMARY KEY,
  "studentId" text NOT NULL,
  "deferredFromIntake" text NOT NULL,
  "nextPreferredIntake" text NOT NULL,
  "deferralDate" text NOT NULL,
  "deferralReason" text,
  "recordedAt" timestamptz DEFAULT CURRENT_TIMESTAMP NOT NULL,
  "recordedBy" text NOT NULL,
  "recordedById" text
);

CREATE INDEX IF NOT EXISTS "idx_deferral_event_student" ON "student_deferral_event" ("studentId");
CREATE INDEX IF NOT EXISTS "idx_deferral_event_recorded_at" ON "student_deferral_event" ("recordedAt");
