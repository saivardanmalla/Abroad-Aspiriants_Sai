import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { buildReportPdf, reportPdfFilename } from "../frontend/src/lib/report-pdf.ts";

describe("Report PDF Export", () => {
  test("reportPdfFilename produces a clean .pdf filename", () => {
    assert.equal(reportPdfFilename("Student Registration"), "student-registration-report.pdf");
    assert.equal(reportPdfFilename("Payment Report"), "payment-report-report.pdf");
  });

  test("buildReportPdf generates a valid multi-page PDF 1.4 binary", () => {
    const rows = Array.from({ length: 45 }, (_, i) => ({
      id: `SEP_${String(i + 1).padStart(3, "0")}`,
      name: `Student ${i + 1}`,
      country: "Germany",
      intake: "Sep 2027",
      status: "Submitted",
      paymentStatus: "Paid",
    }));

    const bytes = buildReportPdf({
      reportTitle: "Student Registration",
      filtersSummary: "Country: Germany, Intake: all",
      matchingStudents: rows.length,
      applicationsCount: 45,
      universitiesCount: 12,
      rows,
    });

    const header = new TextDecoder().decode(bytes.subarray(0, 8));
    const tail = new TextDecoder().decode(bytes.subarray(bytes.length - 10));
    const body = new TextDecoder("latin1").decode(bytes);

    assert.ok(header.startsWith("%PDF-1.4"), "Output starts with %PDF-1.4");
    assert.ok(tail.includes("%%EOF"), "Output ends with %%EOF");
    assert.ok(body.includes("Student Registration"), "Report title present in PDF");
    assert.ok(body.includes("Student 45"), "Paginated final row present in PDF");
  });
});
