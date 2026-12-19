import { test, describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");

describe("Abroad Aspirants: 6 Enhanced Requirements Test Suite", () => {
  test("1. Personal Section: Bachelor's and Master's details separated and synchronized", async () => {
    const { MASTER_DOCUMENT_CHECKLIST } = await import("../frontend/src/lib/documents.ts");
    const { DMAT_STATUS_OPTIONS, isValidGmail } = await import("../frontend/src/lib/types.ts");

    const formContent = fs.readFileSync(
      path.join(root, "frontend/src/pages/student-form.tsx"),
      "utf-8",
    );
    const detailContent = fs.readFileSync(
      path.join(root, "frontend/src/pages/student-detail.tsx"),
      "utf-8",
    );
    const storeContent = fs.readFileSync(path.join(root, "frontend/src/lib/store.ts"), "utf-8");

    // Group testids and labels in student-form.tsx
    assert.ok(
      formContent.includes('data-testid="bachelors-details-group"'),
      "Form has Bachelor's group",
    );
    assert.ok(
      formContent.includes('data-testid="masters-details-group"'),
      "Form has Master's group",
    );
    assert.ok(formContent.includes('label="Bachelor\'s Branch"'), "Bachelor's Branch field label");
    assert.ok(
      formContent.includes('label="Bachelor\'s College / University"'),
      "Bachelor's College label",
    );
    assert.ok(formContent.includes('label="Master\'s Branch"'), "Master's Branch label");
    assert.ok(
      formContent.includes('label="Master\'s College / University"'),
      "Master's College label",
    );

    // Student profile overview and academic tab show bachelor's and master's
    assert.match(
      detailContent,
      /Field\s+label="Bachelor's Branch"/,
      "Detail displays Bachelor's Branch",
    );
    assert.match(
      detailContent,
      /Field\s+label="Bachelor's College \/ University"/,
      "Detail displays Bachelor's College",
    );
    assert.match(
      detailContent,
      /Field\s+label="Master's Branch"/,
      "Detail displays Master's Branch",
    );
    assert.match(
      detailContent,
      /Field\s+label="Master's College \/ University"/,
      "Detail displays Master's College",
    );

    // Backward compatibility in store
    assert.ok(storeContent.includes("bachelorsBranch: bBranch"), "Store maps bachelorsBranch");
    assert.ok(storeContent.includes("bachelorsCollege: bCollege"), "Store maps bachelorsCollege");
  });

  test("2. Account Section: Up to 3 Gmails, single password, optional Recovery Gmails, Recovery Numbers", async () => {
    const { isValidGmail, getStudentRecoveryGmails } = await import("../frontend/src/lib/types.ts");

    // Valid Gmail verification
    assert.equal(isValidGmail("student@gmail.com"), true);
    assert.equal(isValidGmail("STUDENT.OFFICIAL@GMAIL.COM"), true);
    assert.equal(isValidGmail("student@yahoo.com"), false);
    assert.equal(isValidGmail("invalid"), false);
    assert.equal(isValidGmail(""), false);

    const formContent = fs.readFileSync(
      path.join(root, "frontend/src/pages/student-form.tsx"),
      "utf-8",
    );
    const detailContent = fs.readFileSync(
      path.join(root, "frontend/src/pages/student-detail.tsx"),
      "utf-8",
    );

    // Form Gmail controls
    assert.ok(
      formContent.includes('data-testid="student-gmail-section"'),
      "Gmail accounts section",
    );
    assert.ok(formContent.includes('data-testid="add-gmail-button"'), "Add Gmail button");
    assert.ok(formContent.includes('data-testid="student-gmail-input"'), "Primary Gmail input");
    assert.ok(
      formContent.includes('data-testid="student-gmail-2-input"'),
      "Additional Gmail 2 input",
    );
    assert.ok(
      formContent.includes('data-testid="student-gmail-3-input"'),
      "Additional Gmail 3 input",
    );
    assert.ok(formContent.includes('data-testid="remove-gmail-2-button"'), "Remove Gmail 2 button");
    assert.ok(formContent.includes('data-testid="remove-gmail-3-button"'), "Remove Gmail 3 button");

    // Recovery Gmails are all 3 optional
    assert.ok(
      formContent.includes("All recovery emails are optional"),
      "Recovery Gmails helper text indicates optional",
    );
    assert.ok(
      !formContent.includes('label="Recovery Gmail 1"\n                  required'),
      "Recovery Gmail 1 is NOT required",
    );

    // Detail shows primary and additional Gmails
    assert.ok(
      detailContent.includes('Field label="Primary Gmail ID"'),
      "Detail shows Primary Gmail ID",
    );
    assert.ok(
      detailContent.includes('Field label="Additional Gmail ID 2"'),
      "Detail shows Additional Gmail ID 2",
    );
    assert.ok(
      detailContent.includes('Field label="Additional Gmail ID 3"'),
      "Detail shows Additional Gmail ID 3",
    );
  });

  test("3. Payment Section: Formulas, overpayment guard, and dialog validations", async () => {
    const { calculateRemainingAfterPayment, getStudentPaymentDetails } =
      await import("../frontend/src/lib/payment.ts");
    const dialogContent = fs.readFileSync(
      path.join(root, "frontend/src/components/payments/update-payment-dialog.tsx"),
      "utf-8",
    );

    // Math formulas: Net = Fee - Discount; Remaining = Net - (PrevPaid + PayingNow)
    // Example: Total Fee: ₹75,000, Discount: ₹6,000, Net: ₹69,000, Prev: ₹35,000, Due: ₹34,000
    // Pay ₹10,000 -> Total Paid: ₹45,000, Remaining: ₹24,000
    const calc = calculateRemainingAfterPayment(75000, 6000, 35000, 10000);
    assert.equal(calc.totalPayable, 69000);
    assert.equal(calc.currentDueBeforePayment, 34000);
    assert.equal(calc.totalPaidAfterPayment, 45000);
    assert.equal(calc.remainingDueAfterPayment, 24000);
    assert.equal(calc.newStatus, "Partially Paid");

    // Pay full remaining ₹34,000
    const calcFull = calculateRemainingAfterPayment(75000, 6000, 35000, 34000);
    assert.equal(calcFull.totalPaidAfterPayment, 69000);
    assert.equal(calcFull.remainingDueAfterPayment, 0);
    assert.equal(calcFull.newStatus, "Paid");

    // Dialog has overpayment and zero due guards
    assert.ok(
      dialogContent.includes("financialSummary.currentDue <= 0"),
      "Guards when current due is zero",
    );
    assert.ok(
      dialogContent.includes("numAmount > financialSummary.currentDue"),
      "Guards when amount exceeds current due",
    );
    assert.ok(dialogContent.includes("isSaving"), "Guards duplicate submissions");
  });

  test("4. Leads Section: Location filter displaying Indian states", async () => {
    const { INDIA_LOCATION_DATA } = await import("../frontend/src/lib/location-data.ts");
    const leadsContent = fs.readFileSync(
      path.join(root, "frontend/src/pages/leads-page.tsx"),
      "utf-8",
    );

    assert.ok(INDIA_LOCATION_DATA.states.length >= 25, "States list is comprehensive");
    assert.ok(INDIA_LOCATION_DATA.states.includes("Andhra Pradesh"), "Includes Andhra Pradesh");
    assert.ok(INDIA_LOCATION_DATA.states.includes("Telangana"), "Includes Telangana");

    // Location filter dropdown
    assert.ok(leadsContent.includes('placeholder="Location"'), "Leads page has Location filter");
    assert.ok(
      leadsContent.includes('allLabel="All states"'),
      "Location filter has 'All states' option",
    );
    assert.ok(leadsContent.includes("INDIA_LOCATION_DATA.states.map"), "Filters by Indian states");
    assert.ok(
      leadsContent.includes(
        'if (locationFilter !== "all" && l.state !== locationFilter) return false;',
      ),
      "Filters leads by state",
    );
    assert.ok(leadsContent.includes('accessorKey: "state"'), "Table columns include State");
  });

  test("5. Documents Section: Exact 26 Master Checklist Categories in order", async () => {
    const { MASTER_DOCUMENT_CHECKLIST } = await import("../frontend/src/lib/documents.ts");

    assert.equal(MASTER_DOCUMENT_CHECKLIST.length, 26, "Checklist must contain exactly 26 items");

    const expectedNames = [
      "10th Original Certificate",
      "12th Original Certificate",
      "Bachelor’s Transcripts/Marksheets (Semester wise)",
      "Bachelor’s CMM (Consolidated Mark Memo/Overall Transcript)",
      "Bachelor’s Provisional",
      "Bachelor’s Original Degree (OD)",
      "Bachelor’s Grading System (Grade Scale Min- max Grade points)",
      "Bachelors Project Report/Bachelor’s Thesis",
      "Letter of Recommendations 1",
      "Letter of Recommendations 2",
      "Letter of Recommendations 3",
      "Internship/Publications Certificates (if available)",
      "Medium of Instruction (MOI)",
      "Course Module Book (Bachelor’s Syllabus PDF)",
      "Updated CV (Preferred EUROPASSCV)",
      "IELTS",
      "TOEFL",
      "GRE",
      "DMAT (if Available)",
      "Passport both Main & Address page",
      "Passport size photo (JPG)",
      "Signature in JPG format",
      "APS Certificate",
      "German Language Certificate (if available)",
      "Work Experience letter/Offer Letter (if available)",
      "All Master’s Certificates (If Available)",
    ];

    for (let i = 0; i < 26; i++) {
      assert.equal(
        MASTER_DOCUMENT_CHECKLIST[i].name,
        expectedNames[i],
        `Item ${i + 1} must match expected name`,
      );
    }

    // Verify Optional items (containing 'if available' or 'If Available')
    const optionalIndices = [11, 18, 23, 24, 25]; // 0-indexed: 12, 19, 24, 25, 26
    for (let i = 0; i < 26; i++) {
      if (optionalIndices.includes(i)) {
        assert.equal(
          MASTER_DOCUMENT_CHECKLIST[i].required,
          false,
          `Item ${i + 1} (${MASTER_DOCUMENT_CHECKLIST[i].name}) must be optional`,
        );
      } else {
        assert.equal(
          MASTER_DOCUMENT_CHECKLIST[i].required,
          true,
          `Item ${i + 1} (${MASTER_DOCUMENT_CHECKLIST[i].name}) must be required`,
        );
      }
    }

    // Verify Passport special instruction
    const passportItem = MASTER_DOCUMENT_CHECKLIST[19];
    assert.ok(
      passportItem.instruction?.includes("Main") && passportItem.instruction?.includes("Address"),
      "Passport has Main & Address instruction",
    );
  });

  test("6. Academic Section: DMAT status options and conditional score tracking", async () => {
    const { DMAT_STATUS_OPTIONS } = await import("../frontend/src/lib/types.ts");
    assert.deepEqual(DMAT_STATUS_OPTIONS, ["Had Score", "Slot Booked", "Planning to Book Slot"]);

    const formContent = fs.readFileSync(
      path.join(root, "frontend/src/pages/student-form.tsx"),
      "utf-8",
    );
    const detailContent = fs.readFileSync(
      path.join(root, "frontend/src/pages/student-detail.tsx"),
      "utf-8",
    );

    // Form DMAT controls
    assert.ok(
      formContent.includes('data-testid="student-dmat-status-select"'),
      "DMAT status select",
    );
    assert.ok(formContent.includes('data-testid="student-dmat-score-input"'), "DMAT score input");
    assert.ok(
      formContent.includes('draft.dmatStatus === "Had Score"'),
      "Conditional rendering on Had Score",
    );
    assert.ok(
      formContent.includes("DMAT Score is required when Had Score is selected"),
      "Validation for Had Score",
    );

    // Detail displays DMAT
    assert.ok(detailContent.includes('Field label="DMAT Status"'), "Detail displays DMAT Status");
    assert.ok(detailContent.includes('Field label="DMAT Score"'), "Detail displays DMAT Score");
  });
});
