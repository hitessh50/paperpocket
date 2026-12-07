// Writes a small 3-page text PDF for tests. Usage: node scripts/make-test-pdf.mjs out.pdf
import { writeFileSync } from "node:fs";
const out = process.argv[2] || "test.pdf";
const pages = [1, 2, 3].map(
  (n) => `BT /F1 14 Tf 60 720 Td (Test paper page ${n}: attention mechanisms let models weigh context.) Tj ET`,
);
const objs = [];
objs.push("<< /Type /Catalog /Pages 2 0 R >>");
const kids = pages.map((_, i) => `${3 + i * 2} 0 R`).join(" ");
objs.push(`<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`);
const fontId = 3 + pages.length * 2;
pages.forEach((content, i) => {
  objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${4 + i * 2} 0 R /Resources << /Font << /F1 ${fontId} 0 R >> >> >>`);
  objs.push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
});
objs.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
let pdf = "%PDF-1.4\n";
const offs = [];
objs.forEach((o, i) => {
  offs.push(pdf.length);
  pdf += `${i + 1} 0 obj\n${o}\nendobj\n`;
});
const xref = pdf.length;
pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => String(o).padStart(10, "0") + " 00000 n \n").join("")}`;
pdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
writeFileSync(out, pdf, "latin1");
console.log("wrote", out);
