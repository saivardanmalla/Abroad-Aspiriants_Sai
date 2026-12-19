import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { matchStudentToUniversity, suggestedShortlist } from "./eligibility.ts";
import type { Student, University } from "./types.ts";

const baseStudent: Student = {
  id: "STU_TEST",
  name: "Priya Sharma",
  email: "priya@example.com",
  phone1: "+91 9876543210",
  phone2: "",
  country: "UK",
  branch: "BIOTEC",
  college: "Test Institute",
  intake: "Sep 2027",
  employeeId: "EMP_001",
  status: "Added newly",
  paymentStatus: "Pending",
  cgpa: 9.0,
  bachelorsCgpa: 9.0,
  englishTest: "IELTS",
  ielts: 8.0,
  germanLanguage: "None",
  gmailId: "",
  gmailPassword: "",
  recoveryNumber: "",
  device: "",
  twoStep: false,
  totalFee: 0,
  paidAmount: 0,
  discount: 0,
  leadType: "Direct",
  avatarHue: 215,
  notes: "",
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
};

function makeUni(overrides: Partial<University>): University {
  return {
    id: "UNI_TEST",
    name: "Test University",
    location: "London",
    country: "UK",
    branch: "BIOTEC",
    course: "MSc Biotechnology",
    intake: "Sep 2027",
    germanGrade: 2.5,
    ielts: 6.0,
    toefl: 80,
    gre: "Not Required",
    germanLanguage: "None",
    moi: true,
    applicationVia: "Direct",
    applicationFee: 0,
    deadline: "2027-04-01",
    tuitionFees: 20000,
    documentsCourier: "No",
    aptitudeTest: "None",
    archived: false,
    ...overrides,
  };
}

describe("Eligibility & Shortlist Regression Suite", () => {
  test("excludes closed deadlines from suggestedShortlist", () => {
    const originalNow = Date.now;
    Date.now = () => Date.parse("2026-12-19T09:00:00Z");
    try {
      const m = matchStudentToUniversity(
        baseStudent,
        makeUni({ id: "UNI_CLOSED", deadline: "2026-12-01" }),
      );
      assert.equal(m.checks.find((c) => c.id === "deadline")?.actual, "Closed");
      assert.equal(m.checks.find((c) => c.id === "deadline")?.status, "missing");
      assert.deepEqual(suggestedShortlist([m]), []);
    } finally {
      Date.now = originalNow;
    }
  });

  test("holds conflicting post-intake deadlines for review and suppresses Ready to shortlist", () => {
    const originalNow = Date.now;
    Date.now = () => Date.parse("2026-12-19T09:00:00Z");
    try {
      const m = matchStudentToUniversity(
        baseStudent,
        makeUni({ id: "UNI_CONFLICT", intake: "Sep 2027", deadline: "2027-10-01" }),
      );
      assert.equal(m.verdict, "close");
      assert.equal(m.checks.find((c) => c.id === "deadline")?.actual, "Review required");
      assert.equal(
        m.nextSteps.some((s) => s.includes("Ready to shortlist")),
        false,
      );
    } finally {
      Date.now = originalNow;
    }
  });

  test("handles blank or invalid deadlines without NaN days left", () => {
    const originalNow = Date.now;
    Date.now = () => Date.parse("2026-12-19T09:00:00Z");
    try {
      const m = matchStudentToUniversity(
        baseStudent,
        makeUni({ id: "UNI_BLANK", deadline: "" }),
      );
      const deadlineCheck = m.checks.find((c) => c.id === "deadline");
      assert.equal(deadlineCheck?.actual, "Deadline unknown");
      assert.equal(deadlineCheck?.status, "close");
      assert.equal(m.verdict, "close");
      assert.equal(JSON.stringify(m).includes("NaN"), false);
    } finally {
      Date.now = originalNow;
    }
  });

  test("excludes expired past intakes from suggestedShortlist", () => {
    const originalNow = Date.now;
    Date.now = () => Date.parse("2026-12-19T09:00:00Z");
    try {
      const m = matchStudentToUniversity(
        baseStudent,
        makeUni({ id: "UNI_EXPIRED", intake: "Oct 2026", deadline: "2027-02-04" }),
      );
      assert.equal(m.checks.find((c) => c.id === "intake")?.status, "missing");
      assert.deepEqual(suggestedShortlist([m]), []);
    } finally {
      Date.now = originalNow;
    }
  });

  test("normalizes Sep 2027 vs September 2027 as an exact match", () => {
    const originalNow = Date.now;
    Date.now = () => Date.parse("2026-12-19T09:00:00Z");
    try {
      const m = matchStudentToUniversity(
        baseStudent,
        makeUni({ id: "UNI_FULL_MONTH", intake: "September 2027", deadline: "2027-04-01" }),
      );
      assert.equal(m.verdict, "eligible");
      assert.equal(m.score, 100);
      assert.equal(m.checks.find((c) => c.id === "intake")?.status, "met");
    } finally {
      Date.now = originalNow;
    }
  });
});
