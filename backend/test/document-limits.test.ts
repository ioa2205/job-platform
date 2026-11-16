import { describe, expect, it } from "vitest";
import { crc32, deflateRawSync } from "node:zlib";
import PDFDocument from "pdfkit";
import { ArchiveLimitError, assertZipWithinLimits } from "../src/lib/zip-limits.js";
import { CvReadError, MAX_PDF_PAGES, readDocument } from "../src/modules/profile/cv.js";

const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/** A minimal ZIP writer: deflated entries, central directory, end record. */
function zip(files: Array<{ name: string; data: Buffer; declaredSize?: number }>): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const file of files) {
    const name = Buffer.from(file.name);
    const body = deflateRawSync(file.data);
    const size = file.declaredSize ?? file.data.length;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc32(file.data), 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(size, 22);
    local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(crc32(file.data), 16);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(size, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, name, body);
    centrals.push(central, name);
    offset += local.length + name.length + body.length;
  }
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

function docx(documentXml: string, extra: Array<{ name: string; data: Buffer; declaredSize?: number }> = []): Buffer {
  return zip([
    {
      name: "[Content_Types].xml",
      data: Buffer.from(
        '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
      ),
    },
    {
      name: "_rels/.rels",
      data: Buffer.from(
        '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
      ),
    },
    {
      name: "word/document.xml",
      data: Buffer.from(
        `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${documentXml}</w:body></w:document>`,
      ),
    },
    ...extra,
  ]);
}

const paragraph = (text: string) => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`;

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
