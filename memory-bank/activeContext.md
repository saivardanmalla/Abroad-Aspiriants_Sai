# Active Context

## Current Phase: Student Intake Status / Deferral Management & Application Process Types — Fully Verified & Delivered

### Completed Deliverables in this Release
1. **Student Profile — Current Intake / Deferred Student Lifecycle & History**:
   - **Data Model & Types (`src/lib/types.ts`)**:
     - `STUDENT_INTAKE_STATUSES = ["Current Intake Student", "Deferred Student"] as const`.
     - `DeferralEvent` interface tracking `id`, `deferredFromIntake`, `nextPreferredIntake`, `deferralDate`, `deferralReason`, `recordedAt`, `recordedBy`, `recordedById`.
     - Added `intakeStatus`, `originalIntake`, `deferredFromIntake`, `nextPreferredIntake`, `deferralDate`, `deferralReason`, and `deferralHistory` to `Student`.
     - Helpers `isStudentDeferred()` and `getStudentIntakeStatus()`.
   - **Store Mutations & Deferral Transitions (`src/lib/store.ts`)**:
     - `createStudent`: Safely defaults `intakeStatus` to `"Current Intake Student"`, captures `originalIntake`, and initializes `deferralHistory`.
     - `updateStudent`: Handles state transitions:
       - Transition to `"Deferred Student"` generates a `DeferralEvent`, appends to `deferralHistory`, updates `intake = nextPreferredIntake`, preserves `originalIntake`, and records `AuditEvent`.
       - Transition to `"Current Intake Student"` (Reactivation) confirms new active intake, clears working deferral pointers, and **preserves all previous deferral history without wiping**, leaving all applications, payments, and documents intact.
     - Dedicated store actions: `deferStudent(studentId, details)` and `reactivateStudent(studentId, confirmedIntake)`.
   - **Student Form (`src/pages/student-form.tsx`)**:
     - Step 01 (Personal): Added "Student Intake Status" dropdown.
     - Conditionally renders an amber Deferral Details card when `"Deferred Student"` is selected:
       - `Deferred From Intake` (mandatory, loaded from active intakes master data).
       - `Next Preferred Intake` (mandatory, loaded from active intakes; validated `!== deferredFromIntake`).
       - `Deferral Date` (mandatory, defaults to current date, editable).
       - `Deferral Reason` (optional text note).
     - Full validation in `issuesFor("personal")`.
     - Review step displays intake status and deferral breakdown.
   - **Student Profile (`src/pages/student-detail.tsx`)**:
     - Header displays semantic badge (`Current Intake Student` in green vs `Deferred Student` in amber with `Clock` icon).
     - Overview tab renders dedicated **"Student Intake Information"** card:
       - Displays Intake Status, Current / Active Intake, Original Intake, Deferred From Intake, Next Preferred Intake, Deferral Date, and Deferral Reason.
       - "Reactivate Student" button for deferred students; "Defer Student" button for current intake students.
       - Interactive `DeferStudentDialog` and `ReactivateStudentDialog` modals.
       - Deferral History section displaying chronological table of past deferral events.
   - **Students List & Filters (`src/pages/students-page.tsx`)**:
     - Added "Student Intake Status" dropdown filter (`All Students`, `Current Intake Students`, `Deferred Students`).
     - Intake column in table shows an amber `Deferred` pill badge with tooltip for deferred students.
     - CSV export includes `intakeStatus`, `originalIntake`, `deferredFromIntake`, `nextPreferredIntake`, `deferralDate`, `deferralReason`, and `deferralCount`.

2. **Application Module — Application Process Type & Workflow Scope**:
   - **Data Model & Types (`src/lib/types.ts`)**:
     - `APPLICATION_PROCESS_TYPES = ["Complete Process", "Admission Process Only", "Visa Process Only"] as const`.
     - `ApplicationProcessType` with `"Legacy / Unspecified"` safe fallback.
     - `PROCESS_TYPE_CONFIG` defining workflow scopes:
       - `"Complete Process"`: Admission: Applicable, Visa: Applicable (Full service).
       - `"Admission Process Only"`: Admission: Applicable, Visa: Not Included (Admission only; visa handled separately).
       - `"Visa Process Only"`: Admission: Not Included, Visa: Applicable (Visa only; admission already secured).
       - `"Legacy / Unspecified"`: Admission: Unspecified, Visa: Unspecified ("Unclassified legacy application").
     - Non-punitive semantics: "Not Included" is not treated as "Pending", "Incomplete", or "Failed", and does not block progress or auto-complete work.
   - **UI Badge Component (`src/components/applications/process-type-badge.tsx`)**:
     - `ProcessTypeBadge` and `WorkflowScopePills` rendering color-coded process type badges and neutral slate badges for "Not Included" scopes.
   - **Add Application Dialog (`src/components/applications/add-application-dialog.tsx`)**:
     - Mandatory "Application Process Type" field with live explanatory copy and scope preview card.
     - Accessible from Applications page header and Student Profile Applications tab.
   - **Applications Page (`src/pages/applications-page.tsx`)**:
     - Filter dropdown for "Application Process Type" (`All Process Types`, `Complete Process`, `Admission Process Only`, `Visa Process Only`, `Legacy / Unspecified`).
     - "Process Type" column with inline select and `WorkflowScopePills`.
     - CSV export includes `processType`, `admissionScope`, and `visaScope`.
   - **Student Profile → Applications Tab (`src/pages/student-detail.tsx`)**:
     - Displays process type per application individually.
     - Inline dropdown to update process type with instant persistence and toast feedback.
     - Workflow scope pills displayed per row.

### Verification & Quality Gates
- `scripts/deferred-students-and-process-types.test.mjs`: 6/6 passed.
- `scripts/intake-deferral-process-type-m1-m2.test.mjs`: 5/5 passed.
- Full test suite (`npm test`): 59/59 passed across 18 test suites.
- `npm run typecheck`: 0 TypeScript errors.
- `npm run build`: Production build succeeded with code 0.
- `node scripts/browser-smoke.mjs`: Passed on Desktop & Mobile with 0 console errors and 0 page errors.
- `node scripts/verify-deferred-and-process-types.mjs`: Playwright E2E verification passed 100% with dual screenshot artifacts saved.
