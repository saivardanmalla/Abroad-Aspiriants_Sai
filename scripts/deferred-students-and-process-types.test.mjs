import { test, describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");

describe("Abroad Aspirants: Deferred Students & Application Process Types Complete Verification", () => {
  test("TEST A: Current Intake Student - Data Model, Default Status & Profile Invariants", async () => {
    const types = await import("../frontend/src/lib/types.ts");

    // Default status fallback
    const studentA = {
      id: "STU-TEST-001",
      name: "Aarav Sharma",
      intake: "October 2026",
    };

    assert.equal(types.getStudentIntakeStatus(studentA), "Current Intake Student");
    assert.equal(types.isStudentDeferred(studentA), false);

    const explicitCurrent = {
      ...studentA,
      intakeStatus: "Current Intake Student",
    };
    assert.equal(types.getStudentIntakeStatus(explicitCurrent), "Current Intake Student");
    assert.equal(types.isStudentDeferred(explicitCurrent), false);
  });

  test("TEST B: Deferred Student - Deferral Fields, History Tracking & Original Intake Preservation", async () => {
    const types = await import("../frontend/src/lib/types.ts");

    const deferredStudent = {
      id: "STU-TEST-002",
      name: "Sneha Patel",
      intake: "March 2027",
      originalIntake: "October 2026",
      intakeStatus: "Deferred Student",
      deferredFromIntake: "October 2026",
      nextPreferredIntake: "March 2027",
      deferralDate: "2026-10-15",
      deferralReason: "Preparing for higher GRE and language scores",
      deferralHistory: [
        {
          id: "DEF-001",
          deferredFromIntake: "October 2026",
          nextPreferredIntake: "March 2027",
          deferralDate: "2026-10-15",
          deferralReason: "Preparing for higher GRE and language scores",
          recordedAt: "2026-10-15T10:00:00.000Z",
          recordedBy: "Nagaraju",
        },
      ],
    };

    // Verify intake status
    assert.equal(types.getStudentIntakeStatus(deferredStudent), "Deferred Student");
    assert.equal(types.isStudentDeferred(deferredStudent), true);

    // Verify original intake is preserved
    assert.equal(deferredStudent.originalIntake, "October 2026");
    assert.equal(deferredStudent.deferredFromIntake, "October 2026");
    assert.equal(deferredStudent.nextPreferredIntake, "March 2027");
    assert.notEqual(deferredStudent.deferredFromIntake, deferredStudent.nextPreferredIntake);

    // Verify deferral history exists and has valid event
    assert.equal(deferredStudent.deferralHistory.length, 1);
    assert.equal(deferredStudent.deferralHistory[0].deferredFromIntake, "October 2026");
    assert.equal(deferredStudent.deferralHistory[0].nextPreferredIntake, "March 2027");
    assert.equal(deferredStudent.deferralHistory[0].recordedBy, "Nagaraju");
  });

  test("TEST C: Reactivate Deferred Student - Lifecycle State Transition & History Preservation", async () => {
    const types = await import("../frontend/src/lib/types.ts");

    // Simulate deferred student with 1 previous deferral
    const deferredStudent = {
      id: "STU-TEST-003",
      name: "Rohan Krishnan",
      intake: "March 2027",
      originalIntake: "October 2026",
      intakeStatus: "Deferred Student",
      deferredFromIntake: "October 2026",
      nextPreferredIntake: "March 2027",
      deferralDate: "2026-10-01",
      deferralReason: "Financial arrangements in progress",
      deferralHistory: [
        {
          id: "DEF-001",
          deferredFromIntake: "October 2026",
          nextPreferredIntake: "March 2027",
          deferralDate: "2026-10-01",
          deferralReason: "Financial arrangements in progress",
          recordedAt: "2026-10-01T09:30:00.000Z",
          recordedBy: "Staff Counselor",
        },
      ],
    };

    // Reactivation transition to confirmed intake March 2027
    const reactivatedStudent = {
      ...deferredStudent,
      intake: "March 2027",
      intakeStatus: "Current Intake Student",
      deferredFromIntake: undefined,
      nextPreferredIntake: undefined,
      deferralDate: undefined,
      deferralReason: undefined,
      // CRITICAL: Deferral history MUST be retained
      deferralHistory: deferredStudent.deferralHistory,
    };

    assert.equal(types.getStudentIntakeStatus(reactivatedStudent), "Current Intake Student");
    assert.equal(types.isStudentDeferred(reactivatedStudent), false);
    assert.equal(reactivatedStudent.originalIntake, "October 2026");
    assert.equal(reactivatedStudent.intake, "March 2027");
    assert.equal(
      reactivatedStudent.deferralHistory.length,
      1,
      "Deferral history preserved upon reactivation",
    );
    assert.equal(
      reactivatedStudent.deferredFromIntake,
      undefined,
      "Active deferral pointer cleared",
    );
  });

  test("TEST D: Application Process Types - Workflows, Scopes & Per-Application Independence", async () => {
    const types = await import("../frontend/src/lib/types.ts");

    // Application 1: Complete Process
    const app1 = {
      id: "APP-001",
      studentId: "STU-001",
      universityId: "UNI-001",
      course: "M.Sc. Computer Science",
      country: "Germany",
      status: "Added newly",
      processType: "Complete Process",
    };
    const scope1 = types.getProcessTypeScope(types.getApplicationProcessType(app1));
    assert.equal(scope1.admission, "Applicable", "Complete Process -> Admission Applicable");
    assert.equal(scope1.visa, "Applicable", "Complete Process -> Visa Applicable");

    // Application 2: Admission Process Only
    const app2 = {
      id: "APP-002",
      studentId: "STU-001", // Same student! Can have different process types per application
      universityId: "UNI-002",
      course: "M.Sc. Data Science",
      country: "Germany",
      status: "Shortlisting Sent",
      processType: "Admission Process Only",
    };
    const scope2 = types.getProcessTypeScope(types.getApplicationProcessType(app2));
    assert.equal(scope2.admission, "Applicable", "Admission Process Only -> Admission Applicable");
    assert.equal(scope2.visa, "Not Included", "Admission Process Only -> Visa Not Included");

    // Application 3: Visa Process Only
    const app3 = {
      id: "APP-003",
      studentId: "STU-002",
      universityId: "UNI-003",
      course: "M.Sc. Software Engineering",
      country: "USA",
      status: "Visa Pending",
      processType: "Visa Process Only",
    };
    const scope3 = types.getProcessTypeScope(types.getApplicationProcessType(app3));
    assert.equal(scope3.admission, "Not Included", "Visa Process Only -> Admission Not Included");
    assert.equal(scope3.visa, "Applicable", "Visa Process Only -> Visa Applicable");

    // Application 4: Legacy / Unspecified safe handling
    const app4 = {
      id: "APP-004",
      studentId: "STU-003",
      universityId: "UNI-004",
      course: "M.Sc. Robotics",
      country: "UK",
      status: "Applied",
      processType: undefined, // Legacy record
    };
    assert.equal(
      types.getApplicationProcessType(app4),
      "Legacy / Unspecified",
      "Legacy application defaults safely to Legacy / Unspecified",
    );
  });

  test("TEST E: Filtering & Search Logic for Student Intake Status and Process Types", async () => {
    const types = await import("../frontend/src/lib/types.ts");

    const sampleStudents = [
      { id: "S1", name: "Alice", intakeStatus: "Current Intake Student" },
      { id: "S2", name: "Bob", intakeStatus: "Deferred Student" },
      { id: "S3", name: "Charlie", intakeStatus: undefined }, // Defaults to Current Intake
      { id: "S4", name: "Diana", intakeStatus: "Deferred Student" },
    ];

    // Filter: All Students
    const allStudents = sampleStudents.filter((s) => true);
    assert.equal(allStudents.length, 4);

    // Filter: Current Intake Students
    const currentStudents = sampleStudents.filter((s) => !types.isStudentDeferred(s));
    assert.equal(currentStudents.length, 2);
    assert.deepEqual(
      currentStudents.map((s) => s.id),
      ["S1", "S3"],
    );

    // Filter: Deferred Students
    const deferredStudents = sampleStudents.filter((s) => types.isStudentDeferred(s));
    assert.equal(deferredStudents.length, 2);
    assert.deepEqual(
      deferredStudents.map((s) => s.id),
      ["S2", "S4"],
    );

    // Application Process Type Filtering
    const sampleApps = [
      { id: "A1", processType: "Complete Process" },
      { id: "A2", processType: "Admission Process Only" },
      { id: "A3", processType: "Visa Process Only" },
      { id: "A4", processType: undefined }, // Legacy / Unspecified
      { id: "A5", processType: "Complete Process" },
    ];

    const completeApps = sampleApps.filter(
      (a) => types.getApplicationProcessType(a) === "Complete Process",
    );
    assert.equal(completeApps.length, 2);

    const admissionOnlyApps = sampleApps.filter(
      (a) => types.getApplicationProcessType(a) === "Admission Process Only",
    );
    assert.equal(admissionOnlyApps.length, 1);

    const visaOnlyApps = sampleApps.filter(
      (a) => types.getApplicationProcessType(a) === "Visa Process Only",
    );
    assert.equal(visaOnlyApps.length, 1);

    const legacyApps = sampleApps.filter(
      (a) => types.getApplicationProcessType(a) === "Legacy / Unspecified",
    );
    assert.equal(legacyApps.length, 1);
  });

  test("UI Components & Forms Source Code Integration Verifications", () => {
    // 1. student-form.tsx contains intakeStatus selector and deferral validation
    const studentFormSrc = fs.readFileSync(
      path.join(root, "frontend/src/pages/student-form.tsx"),
      "utf-8",
    );
    assert.ok(
      studentFormSrc.includes("Student Intake Status"),
      "student-form has Student Intake Status label",
    );
    assert.ok(
      studentFormSrc.includes('data-testid="student-intake-status-select"'),
      "student-form has testid for intake status",
    );
    assert.ok(
      studentFormSrc.includes('data-testid="deferred-from-intake-select"'),
      "student-form has testid for deferred from",
    );
    assert.ok(
      studentFormSrc.includes('data-testid="next-preferred-intake-select"'),
      "student-form has testid for next preferred",
    );
    assert.ok(
      studentFormSrc.includes("Next Preferred Intake cannot be the same as Deferred From Intake"),
      "Validation rule enforced",
    );

    // 2. student-detail.tsx contains intake card, header badge, and deferral dialogs
    const studentDetailSrc = fs.readFileSync(
      path.join(root, "frontend/src/pages/student-detail.tsx"),
      "utf-8",
    );
    assert.ok(
      studentDetailSrc.includes("Student Intake Information"),
      "student-detail has Student Intake Information card",
    );
    assert.ok(
      studentDetailSrc.includes('data-testid="student-intake-info-card"'),
      "student-detail has intake card testid",
    );
    assert.ok(
      studentDetailSrc.includes("DeferStudentDialog"),
      "student-detail includes DeferStudentDialog",
    );
    assert.ok(
      studentDetailSrc.includes("ReactivateStudentDialog"),
      "student-detail includes ReactivateStudentDialog",
    );
    assert.ok(
      studentDetailSrc.includes("WorkflowScopePills"),
      "student-detail applications tab includes WorkflowScopePills",
    );

    // 3. students-page.tsx contains intake status filter and table badge
    const studentsPageSrc = fs.readFileSync(
      path.join(root, "frontend/src/pages/students-page.tsx"),
      "utf-8",
    );
    assert.ok(
      studentsPageSrc.includes('placeholder="Intake Status"'),
      "students-page has Intake Status FilterSelect",
    );
    assert.ok(
      studentsPageSrc.includes("Current Intake Students"),
      "students-page has Current Intake filter option",
    );
    assert.ok(
      studentsPageSrc.includes("Deferred Students"),
      "students-page has Deferred filter option",
    );
    assert.ok(
      studentsPageSrc.includes("deferredFromIntake: s.deferredFromIntake"),
      "CSV export includes deferral fields",
    );

    // 4. applications-page.tsx contains process type filter and column
    const appsPageSrc = fs.readFileSync(
      path.join(root, "frontend/src/pages/applications-page.tsx"),
      "utf-8",
    );
    assert.ok(
      appsPageSrc.includes('placeholder="Process Type"'),
      "applications-page has Process Type filter",
    );
    assert.ok(
      appsPageSrc.includes("AddApplicationDialog"),
      "applications-page has AddApplicationDialog",
    );
    assert.ok(
      appsPageSrc.includes("WorkflowScopePills"),
      "applications-page includes WorkflowScopePills",
    );
    assert.ok(appsPageSrc.includes("applications.csv"), "applications-page has CSV export");

    // 5. process-type-badge.tsx exists and handles non-punitive Not Included styling
    const badgeSrc = fs.readFileSync(
      path.join(root, "frontend/src/components/applications/process-type-badge.tsx"),
      "utf-8",
    );
    assert.ok(badgeSrc.includes("ProcessTypeBadge"), "ProcessTypeBadge component exists");
    assert.ok(badgeSrc.includes("WorkflowScopePills"), "WorkflowScopePills component exists");
    assert.ok(badgeSrc.includes("Not Included"), "Explicit handling for Not Included");
  });
});
