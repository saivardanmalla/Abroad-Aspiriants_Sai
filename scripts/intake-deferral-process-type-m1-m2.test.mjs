import { test, describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");

describe("Abroad Aspirants: Milestone 1 & Milestone 2 Verification Suite", () => {
  test("Milestone 1: Student Intake Statuses and Deferral Helpers in types.ts", async () => {
    const types = await import("../frontend/src/lib/types.ts");

    // 1. STUDENT_INTAKE_STATUSES export
    assert.ok(Array.isArray(types.STUDENT_INTAKE_STATUSES), "STUDENT_INTAKE_STATUSES is an array");
    assert.deepEqual(
      [...types.STUDENT_INTAKE_STATUSES],
      ["Current Intake Student", "Deferred Student"],
      "STUDENT_INTAKE_STATUSES contains Current Intake Student and Deferred Student",
    );

    // 2. isStudentDeferred helper
    assert.equal(types.isStudentDeferred({ intakeStatus: "Deferred Student" }), true);
    assert.equal(types.isStudentDeferred({ intakeStatus: "Current Intake Student" }), false);
    assert.equal(types.isStudentDeferred({}), false);
    assert.equal(types.isStudentDeferred(null), false);
    assert.equal(types.isStudentDeferred(undefined), false);

    // 3. getStudentIntakeStatus helper with safe default
    assert.equal(
      types.getStudentIntakeStatus({ intakeStatus: "Deferred Student" }),
      "Deferred Student",
    );
    assert.equal(
      types.getStudentIntakeStatus({ intakeStatus: "Current Intake Student" }),
      "Current Intake Student",
    );
    assert.equal(types.getStudentIntakeStatus({}), "Current Intake Student");
    assert.equal(types.getStudentIntakeStatus(null), "Current Intake Student");
    assert.equal(types.getStudentIntakeStatus(undefined), "Current Intake Student");
  });

  test("Milestone 1: Application Process Types & Legacy / Unspecified Support in types.ts", async () => {
    const types = await import("../frontend/src/lib/types.ts");

    // 1. APPLICATION_PROCESS_TYPES export
    assert.ok(
      Array.isArray(types.APPLICATION_PROCESS_TYPES),
      "APPLICATION_PROCESS_TYPES is an array",
    );
    assert.deepEqual(
      [...types.APPLICATION_PROCESS_TYPES],
      ["Complete Process", "Admission Process Only", "Visa Process Only"],
      "APPLICATION_PROCESS_TYPES has 3 standard client options",
    );

    // 2. PROCESS_TYPE_CONFIG export & scopes
    assert.ok(types.PROCESS_TYPE_CONFIG, "PROCESS_TYPE_CONFIG exists");
    assert.equal(types.PROCESS_TYPE_CONFIG["Complete Process"].admission, "Applicable");
    assert.equal(types.PROCESS_TYPE_CONFIG["Complete Process"].visa, "Applicable");

    assert.equal(types.PROCESS_TYPE_CONFIG["Admission Process Only"].admission, "Applicable");
    assert.equal(types.PROCESS_TYPE_CONFIG["Admission Process Only"].visa, "Not Included");

    assert.equal(types.PROCESS_TYPE_CONFIG["Visa Process Only"].admission, "Not Included");
    assert.equal(types.PROCESS_TYPE_CONFIG["Visa Process Only"].visa, "Applicable");

    // CRITICAL REQUIREMENT: Legacy / Unspecified configuration
    assert.ok(
      types.PROCESS_TYPE_CONFIG["Legacy / Unspecified"],
      "Legacy / Unspecified config exists",
    );
    assert.equal(types.PROCESS_TYPE_CONFIG["Legacy / Unspecified"].admission, "Unspecified");
    assert.equal(types.PROCESS_TYPE_CONFIG["Legacy / Unspecified"].visa, "Unspecified");

    // 3. getApplicationProcessType helper: MUST NOT silently assume Complete Process
    assert.equal(
      types.getApplicationProcessType({ processType: "Complete Process" }),
      "Complete Process",
    );
    assert.equal(
      types.getApplicationProcessType({ processType: "Admission Process Only" }),
      "Admission Process Only",
    );
    assert.equal(
      types.getApplicationProcessType({ processType: "Visa Process Only" }),
      "Visa Process Only",
    );
    assert.equal(
      types.getApplicationProcessType({ processType: undefined }),
      "Legacy / Unspecified",
      "Undefined processType resolves to Legacy / Unspecified",
    );
    assert.equal(
      types.getApplicationProcessType({}),
      "Legacy / Unspecified",
      "Empty application object resolves to Legacy / Unspecified",
    );
    assert.equal(
      types.getApplicationProcessType(null),
      "Legacy / Unspecified",
      "Null application resolves to Legacy / Unspecified",
    );

    // 4. getProcessTypeScope helper
    assert.equal(types.getProcessTypeScope("Complete Process").label, "Complete Process");
    assert.equal(types.getProcessTypeScope("Admission Process Only").visa, "Not Included");
    assert.equal(types.getProcessTypeScope("Visa Process Only").admission, "Not Included");
    assert.equal(types.getProcessTypeScope("Legacy / Unspecified").label, "Legacy / Unspecified");
    assert.equal(types.getProcessTypeScope("NonExistent").label, "Legacy / Unspecified");
    assert.equal(types.getProcessTypeScope(undefined).label, "Legacy / Unspecified");
  });

  test("Milestone 2: Store Method Signatures and Logic in store.ts", () => {
    const storeSource = fs.readFileSync(path.join(root, "frontend/src/lib/store.ts"), "utf-8");

    // Check AppStore interface includes deferStudent and reactivateStudent
    assert.ok(storeSource.includes("deferStudent: ("), "AppStore declares deferStudent");
    assert.ok(storeSource.includes("reactivateStudent: ("), "AppStore declares reactivateStudent");

    // Check implementation of deferStudent and reactivateStudent
    assert.ok(
      storeSource.includes("deferStudent: (studentId, input) =>"),
      "store implements deferStudent",
    );
    assert.ok(
      storeSource.includes("reactivateStudent: (studentId, confirmedIntake) =>"),
      "store implements reactivateStudent",
    );

    // Check transitions and audit logging
    assert.ok(
      storeSource.includes('patch.intakeStatus === "Deferred Student"'),
      "Handles transition to Deferred Student",
    );
    assert.ok(
      storeSource.includes('patch.intakeStatus === "Current Intake Student"'),
      "Handles transition to Current Intake Student",
    );
    assert.ok(
      storeSource.includes("originalIntake: prev.originalIntake || prev.intake"),
      "Preserves originalIntake on update",
    );
    assert.ok(
      storeSource.includes("prev.deferralHistory"),
      "Preserves deferralHistory without wiping on reactivation",
    );

    // Check upsertApplication processType preservation
    assert.ok(
      storeSource.includes(
        'processType: data.processType ?? exists?.processType ?? "Complete Process"',
      ),
      "upsertApplication preserves processType",
    );

    // Check createApplicationsFromShortlist default processType
    assert.ok(
      storeSource.includes('processType: "Complete Process"'),
      "createApplicationsFromShortlist sets processType",
    );
  });

  test("Milestone 2: Mock Seed Data contains Deferred Students and Varied Process Types", async () => {
    const { createSeed } = await import("../frontend/src/lib/mock-data.ts");
    const seed = createSeed();

    // Check students intakeStatus
    const currentStudents = seed.students.filter(
      (s) => s.intakeStatus === "Current Intake Student",
    );
    const deferredStudents = seed.students.filter((s) => s.intakeStatus === "Deferred Student");

    assert.ok(
      currentStudents.length > 50,
      `Seeded plenty of current students (found ${currentStudents.length})`,
    );
    assert.ok(
      deferredStudents.length >= 2,
      `Seeded at least 2 deferred students (found ${deferredStudents.length})`,
    );

    // Verify deferred student 1 details (Sneha Patel - index 4)
    const sneha = seed.students.find((s) => s.name === "Sneha Patel");
    assert.ok(sneha, "Sneha Patel is seeded");
    assert.equal(sneha.intakeStatus, "Deferred Student");
    assert.equal(sneha.nextPreferredIntake, "Mar 2027");
    assert.equal(sneha.deferredFromIntake, "Oct 2026");
    assert.equal(sneha.deferralDate, "2026-09-18");
    assert.ok(sneha.deferralReason && sneha.deferralReason.length > 0, "Sneha has deferralReason");
    assert.ok(
      sneha.deferralHistory && sneha.deferralHistory.length >= 1,
      "Sneha has populated deferralHistory",
    );

    // Verify deferred student 2 details (index 7)
    const def2 = deferredStudents.find((s) => s.id !== sneha.id);
    assert.ok(def2, "Second deferred student exists");
    assert.ok(def2.deferredFromIntake, "Second deferred student has deferredFromIntake");
    assert.ok(def2.nextPreferredIntake, "Second deferred student has nextPreferredIntake");
    assert.ok(
      def2.deferralHistory && def2.deferralHistory.length >= 1,
      "Second deferred student has deferralHistory",
    );

    // Verify reactivated student (Ananya Reddy - index 2) has past deferralHistory preserved
    const ananya = seed.students.find((s) => s.name === "Ananya Reddy");
    assert.ok(ananya, "Ananya Reddy is seeded");
    assert.equal(ananya.intakeStatus, "Current Intake Student");
    assert.ok(
      ananya.deferralHistory && ananya.deferralHistory.length >= 1,
      "Ananya has past deferralHistory preserved",
    );

    // Check applications processType distribution
    const completeApps = seed.applications.filter((a) => a.processType === "Complete Process");
    const admissionOnlyApps = seed.applications.filter(
      (a) => a.processType === "Admission Process Only",
    );
    const visaOnlyApps = seed.applications.filter((a) => a.processType === "Visa Process Only");
    const legacyUnspecifiedApps = seed.applications.filter((a) => a.processType === undefined);

    assert.ok(completeApps.length > 0, `Complete Process apps exist (${completeApps.length})`);
    assert.ok(
      admissionOnlyApps.length > 0,
      `Admission Process Only apps exist (${admissionOnlyApps.length})`,
    );
    assert.ok(visaOnlyApps.length > 0, `Visa Process Only apps exist (${visaOnlyApps.length})`);
    assert.ok(
      legacyUnspecifiedApps.length > 0,
      `Legacy / Unspecified apps exist (${legacyUnspecifiedApps.length})`,
    );
  });

  test("Database Migration File 0002_student_deferral_and_process_type.sql exists and is valid", () => {
    const migrationPath = path.join(root, "migrations/0002_student_deferral_and_process_type.sql");
    assert.ok(fs.existsSync(migrationPath), "Migration file exists");
    const content = fs.readFileSync(migrationPath, "utf-8");
    assert.ok(content.includes('"intakeStatus"'), "Migration adds intakeStatus");
    assert.ok(content.includes('"deferralHistory"'), "Migration adds deferralHistory");
    assert.ok(content.includes('"processType"'), "Migration adds processType");
    assert.ok(
      content.includes('"student_deferral_event"'),
      "Migration creates student_deferral_event table",
    );
  });
});
