import {
  RECEIPT_LOGO_HEIGHT,
  RECEIPT_LOGO_WIDTH,
  getReceiptLogoBytes,
} from "./receipt-logo-data.ts";

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const MARGIN = 40;

export interface ReportPdfRow {
  id: string;
  name: string;
  country: string;
  intake: string;
  status: string;
  paymentStatus: string;
}

export interface ReportPdfOptions {
  reportTitle: string;
  filtersSummary: string;
  matchingStudents: number;
  applicationsCount: number;
  universitiesCount: number;
  rows: ReportPdfRow[];
  generatedAt?: Date;
}

export function reportPdfFilename(reportTitle: string): string {
  const slug =
    reportTitle
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "report";
  return `${slug}-report.pdf`;
}

function displayText(input: string): string {
  return input
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[^\t\x20-\xFF]/g, "?")
    .replace(/\s+/g, " ")
    .trim();
}

function pdfLiteral(input: string): string {
  const text = displayText(input);
  let out = "";
  for (const ch of text) {
    const c = ch.charCodeAt(0);
    if (ch === "\\" || ch === "(" || ch === ")") out += `\\${ch}`;
    else if (c >= 32 && c <= 126) out += ch;
    else if (c >= 160 && c <= 255) out += `\\${c.toString(8).padStart(3, "0")}`;
    else out += " ";
  }
  return `(${out})`;
}

function truncateText(input: string, maxChars: number): string {
  const clean = displayText(input);
  if (clean.length <= maxChars) return clean;
  return `${clean.slice(0, Math.max(0, maxChars - 3))}...`;
}

function num(n: number): string {
  return n.toFixed(2);
}

function rgb(hex: string): string {
  const v = hex.replace("#", "");
  const r = parseInt(v.slice(0, 2), 16) / 255;
  const g = parseInt(v.slice(2, 4), 16) / 255;
  const b = parseInt(v.slice(4, 6), 16) / 255;
  return `${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)}`;
}

export function buildReportPdf(opts: ReportPdfOptions): Uint8Array {
  const generated = (opts.generatedAt ?? new Date()).toLocaleString();
  const pages: { ops: string[] }[] = [];
  let ops: string[] = [];
  let y = PAGE_H - MARGIN;

  const textOp = (
    x: number,
    baselineY: number,
    value: string,
    font: "F1" | "F2",
    size: number,
    hex = "#0F172A",
  ) => {
    ops.push(
      `BT /${font} ${num(size)} Tf ${rgb(hex)} rg 1 0 0 1 ${num(x)} ${num(baselineY)} Tm ${pdfLiteral(value)} Tj ET`,
    );
  };

  const rectOp = (x: number, bottomY: number, w: number, h: number, fillHex: string) => {
    ops.push(`${rgb(fillHex)} rg ${num(x)} ${num(bottomY)} ${num(w)} ${num(h)} re f`);
  };

  const lineOp = (x1: number, y1: number, x2: number, y2: number, strokeHex = "#CBD5E1") => {
    ops.push(`${rgb(strokeHex)} RG 0.6 w ${num(x1)} ${num(y1)} m ${num(x2)} ${num(y2)} l S`);
  };

  const drawHeader = (pageNumber: number) => {
    ops = [];
    y = PAGE_H - MARGIN;
    const logoW = 92;
    const logoH = (logoW * RECEIPT_LOGO_HEIGHT) / RECEIPT_LOGO_WIDTH;
    ops.push(`q ${num(logoW)} 0 0 ${num(logoH)} ${num(MARGIN)} ${num(y - logoH)} cm /ImLogo Do Q`);
    textOp(MARGIN + logoW + 14, y - 16, "ABROAD ASPIRANTS CRM", "F2", 9, "#475569");
    textOp(MARGIN + logoW + 14, y - 34, opts.reportTitle, "F2", 16, "#0F172A");
    textOp(PAGE_W - MARGIN - 150, y - 16, `Generated: ${generated}`, "F1", 8, "#64748B");
    textOp(PAGE_W - MARGIN - 150, y - 28, `Page ${pageNumber}`, "F1", 8, "#64748B");
    y -= Math.max(logoH, 42) + 14;
    lineOp(MARGIN, y, PAGE_W - MARGIN, y, "#CBD5E1");
    y -= 18;
  };

  const drawTableHeader = () => {
    rectOp(MARGIN, y - 16, PAGE_W - MARGIN * 2, 20, "#F1F5F9");
    textOp(MARGIN + 6, y - 10, "ID", "F2", 8.5, "#334155");
    textOp(MARGIN + 78, y - 10, "Name", "F2", 8.5, "#334155");
    textOp(MARGIN + 206, y - 10, "Country", "F2", 8.5, "#334155");
    textOp(MARGIN + 286, y - 10, "Intake", "F2", 8.5, "#334155");
    textOp(MARGIN + 356, y - 10, "Status", "F2", 8.5, "#334155");
    textOp(MARGIN + 448, y - 10, "Payment", "F2", 8.5, "#334155");
    y -= 24;
  };

  drawHeader(1);

  // Filters & KPI summary box
  textOp(MARGIN, y, `Filters: ${truncateText(opts.filtersSummary, 95)}`, "F1", 9, "#475569");
  y -= 18;
  rectOp(MARGIN, y - 26, PAGE_W - MARGIN * 2, 32, "#F8FAFC");
  textOp(MARGIN + 10, y - 14, `Matching Students: ${opts.matchingStudents}`, "F2", 9.5, "#0F172A");
  textOp(MARGIN + 185, y - 14, `Applications: ${opts.applicationsCount}`, "F2", 9.5, "#0F172A");
  textOp(MARGIN + 345, y - 14, `Universities: ${opts.universitiesCount}`, "F2", 9.5, "#0F172A");
  y -= 42;

  drawTableHeader();

  if (opts.rows.length === 0) {
    textOp(
      MARGIN + 6,
      y - 6,
      "No matching student records for the selected filters.",
      "F1",
      9.5,
      "#64748B",
    );
    pages.push({ ops });
  } else {
    for (const row of opts.rows) {
      if (y < MARGIN + 34) {
        pages.push({ ops });
        drawHeader(pages.length + 1);
        drawTableHeader();
      }
      textOp(MARGIN + 6, y - 6, truncateText(row.id, 13), "F1", 8.5, "#0F172A");
      textOp(MARGIN + 78, y - 6, truncateText(row.name, 22), "F1", 8.5, "#0F172A");
      textOp(MARGIN + 206, y - 6, truncateText(row.country, 14), "F1", 8.5, "#0F172A");
      textOp(MARGIN + 286, y - 6, truncateText(row.intake, 12), "F1", 8.5, "#0F172A");
      textOp(MARGIN + 356, y - 6, truncateText(row.status, 17), "F1", 8.5, "#0F172A");
      textOp(MARGIN + 448, y - 6, truncateText(row.paymentStatus, 14), "F1", 8.5, "#0F172A");
      lineOp(MARGIN, y - 13, PAGE_W - MARGIN, y - 13, "#E2E8F0");
      y -= 18;
    }
    pages.push({ ops });
  }

  const logoBytes = getReceiptLogoBytes();
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [0];
  let currentOffset = 0;

  const pushString = (str: string) => {
    const bytes = encoder.encode(str);
    chunks.push(bytes);
    currentOffset += bytes.length;
  };

  const pushBytes = (bytes: Uint8Array) => {
    chunks.push(bytes);
    currentOffset += bytes.length;
  };

  pushString("%PDF-1.4\n");

  const startObj = (id: number) => {
    offsets[id] = currentOffset;
    pushString(`${id} 0 obj\n`);
  };

  const endObj = () => pushString("endobj\n");

  startObj(1);
  pushString("<< /Type /Catalog /Pages 2 0 R >>\n");
  endObj();

  const pageObjectIds = pages.map((_, i) => 6 + i * 2);
  startObj(2);
  pushString(
    `<< /Type /Pages /Kids [${pageObjectIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pages.length} >>\n`,
  );
  endObj();

  startObj(3);
  pushString("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\n");
  endObj();

  startObj(4);
  pushString(
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\n",
  );
  endObj();

  startObj(5);
  pushString(
    `<< /Type /XObject /Subtype /Image /Width ${RECEIPT_LOGO_WIDTH} /Height ${RECEIPT_LOGO_HEIGHT} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${logoBytes.length} >>\nstream\n`,
  );
  pushBytes(logoBytes);
  pushString("\nendstream\n");
  endObj();

  pages.forEach((p, index) => {
    const pageId = 6 + index * 2;
    const contentId = pageId + 1;
    const stream = encoder.encode(`${p.ops.join("\n")}\n`);

    startObj(pageId);
    pushString(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(PAGE_W)} ${num(PAGE_H)}] /Contents ${contentId} 0 R /Resources << /Font << /F1 3 0 R /F2 4 0 R >> /XObject << /ImLogo 5 0 R >> >> >>\n`,
    );
    endObj();

    startObj(contentId);
    pushString(`<< /Length ${stream.length} >>\nstream\n`);
    pushBytes(stream);
    pushString("endstream\n");
    endObj();
  });

  const xrefAt = currentOffset;
  let xref = `xref\n0 ${offsets.length}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i += 1) {
    xref += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  pushString(xref);
  pushString(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xrefAt}\n%%EOF`);

  const totalLength = chunks.reduce((acc, c) => acc + c.length, 0);
  const result = new Uint8Array(totalLength);
  let pos = 0;
  for (const c of chunks) {
    result.set(c, pos);
    pos += c.length;
  }
  return result;
}

export function downloadPdfBytes(filename: string, bytes: Uint8Array) {
  const copy = bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  ) as ArrayBuffer;
  const blob = new Blob([copy], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}
