import { describe, expect, it } from "vitest";
import { createTranslator } from "@/i18n";
import { ADDED_MAX_BYTES, addedFileProblem, addedLine, mergeFiles, readState, rowName } from "./added";

const i18n = createTranslator("en");
const fake = (name: string, size = 10, type = "") => ({ name, size, type, lastModified: 1 }) as File;

/** Applicants the employer adds (HIRING_PLAN.md H6). */
describe("added applicants", () => {
  it("accepts the CV types by media type or, without one, by extension", () => {
    expect(addedFileProblem(fake("a.pdf", 10, "application/pdf"))).toBeNull();
    expect(addedFileProblem(fake("b.DOCX"))).toBeNull();
    expect(addedFileProblem(fake("c.webp", 10, "image/webp"))).toBeNull();
    expect(addedFileProblem(fake("d.doc", 10, "application/msword"))).toBe("unsupported_file");
    expect(addedFileProblem(fake("e.txt"))).toBe("unsupported_file");
    expect(addedFileProblem(fake("f.pdf", ADDED_MAX_BYTES + 1, "application/pdf"))).toBe("file_too_large");
    expect(addedFileProblem(fake("g.pdf", 0, "application/pdf"))).toBe("file_too_large");
  });

  it("keeps at most 10 files and skips one already chosen", () => {
    const first = Array.from({ length: 8 }, (_, i) => fake(`cv-${i}.pdf`, i + 1));
    const { files, dropped } = mergeFiles(first, [first[0]!, fake("x.pdf", 100), fake("y.pdf", 101), fake("z.pdf", 102)]);
    expect(files).toHaveLength(10);
    expect(dropped).toBe(1);
  });

  it("says who added a person and how, and nothing for platform applicants", () => {
    expect(addedLine({ source: "added", added: { by: "Dilnoza", via: "telegram", read: "read" } }, i18n)).toBe(
      "Added by Dilnoza · Telegram",
    );
    expect(addedLine({ source: "added", added: { by: null, via: "upload", read: "read" } }, i18n)).toBe("Added · upload");
    expect(addedLine({ source: "platform", added: null }, i18n)).toBeNull();
  });

  it("names a person not read yet as a new applicant, and a withdrawn one as before", () => {
    const reading = { fullName: null, source: "added" as const, added: { by: null, via: "upload" as const, read: "reading" as const } };
    expect(rowName(reading, i18n)).toBe("New applicant");
    expect(readState(reading)).toBe("reading");
    expect(readState({ ...reading, added: { ...reading.added, read: "read" } })).toBeNull();
    expect(rowName({ fullName: null, source: "platform", added: null }, i18n)).toBe(i18n.t("employer.applicants.withdrawnName"));
    expect(rowName({ ...reading, fullName: "Aziz Karimov" }, i18n)).toBe("Aziz Karimov");
  });
});
