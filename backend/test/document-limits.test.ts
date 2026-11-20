import { describe, expect, it } from "vitest";
import PDFDocument from "pdfkit";
import { ArchiveLimitError, assertZipWithinLimits } from "../src/lib/zip-limits.js";
import { docx, paragraph, zip } from "./files.js";
import { CvReadError, MAX_PDF_PAGES, readDocument } from "../src/modules/profile/cv.js";

const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

async function pdfWithPages(pages: number): Promise<Buffer> {
  const doc = new PDFDocument({ autoFirstPage: false });
  const chunks: Buffer[] = [];
  doc.on("data", (c: Buffer) => chunks.push(c));
  const done = new Promise<void>((resolve) => doc.on("end", () => resolve()));
  for (let i = 0; i < pages; i++) doc.addPage().text(`Page ${i + 1} of a curriculum vitae with enough words to read.`);
  doc.end();
  await done;
  return Buffer.concat(chunks);
}

describe("uploaded document limits", () => {
  it("still reads an ordinary DOCX", async () => {
    const read = await readDocument(docx(paragraph("Dilnoza Karimova") + paragraph("Accountant, 5 years")), DOCX);
    expect(read.text).toContain("Dilnoza Karimova");
    expect(read.text).toContain("Accountant, 5 years");
  });

  it("refuses a DOCX that unpacks to gigabytes-scale data (decompression bomb)", async () => {
    // 60 MB of zeros deflates to about 60 KB; the archive claims it is tiny.
    const bomb = docx(paragraph("CV"), [{ name: "word/media/padding.bin", data: Buffer.alloc(60 * 1024 * 1024), declaredSize: 10 }]);
    expect(bomb.length).toBeLessThan(200_000);
    expect(() => assertZipWithinLimits(bomb)).toThrow(ArchiveLimitError);
    await expect(readDocument(bomb, DOCX)).rejects.toBeInstanceOf(CvReadError);
  });

  it("refuses archives with too many entries and damaged archives", () => {
    const many = zip(Array.from({ length: 1001 }, (_, i) => ({ name: `f${i}.xml`, data: Buffer.from("x") })));
    expect(() => assertZipWithinLimits(many)).toThrow(/too many/);
    const good = docx(paragraph("ok"));
    expect(() => assertZipWithinLimits(good.subarray(0, good.length - 30))).toThrow(ArchiveLimitError);
  });

  it("reads a normal PDF and refuses one with more pages than a CV has", async () => {
    expect((await readDocument(await pdfWithPages(3), "application/pdf")).text).toContain("Page 3");
    await expect(readDocument(await pdfWithPages(MAX_PDF_PAGES + 1), "application/pdf")).rejects.toThrow(/too long/);
  });
});
