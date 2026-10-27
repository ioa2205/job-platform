import { describe, expect, it } from "vitest";
import { getDocumentProxy, extractText } from "unpdf";
import { renderCvPdf, cvContact, cvPeriod } from "../src/modules/applications/pdf.js";
import type { ApplicationMaterials } from "../src/db/schema.js";

const cv: ApplicationMaterials["cv"] = {
  fullName: "Aziza Ғуломова",
  headline: "Software engineer",
  location: "Tashkent, Uzbekistan",
  contacts: [
    { type: "email", value: "aziza+jobs@example.com" },
    { type: "phone", value: "+998 (90) 123-45-67" },
    { type: "linkedin", value: "www.linkedin.com/in/aziza/?trk=cv#about" },
    { type: "github", value: "https://github.com/Aziza" },
    { type: "website", value: "https://work.example.com/MyProject?ref=CV#demo", label: "Portfolio" },
  ],
  summary: { text: "Engineer building accessible tools for communities.", factIds: ["summary"] },
  experience: [
    {
      factId: "job",
      title: "Software engineer",
      company: "Example",
      period: "2024-01 – present",
      location: "Remote",
      bullets: [{ text: "Built reliable tools used by colleagues.", factIds: ["job"] }],
    },
  ],
  education: [],
  projects: [
    {
      factId: "project",
      title: "Community planner",
      company: null,
      period: null,
      url: "https://github.com/Aziza/Planner?tab=readme#setup",
      bullets: [{ text: "Helped volunteers coordinate their work.", factIds: ["project"] }],
    },
  ],
  skills: [{ text: "TypeScript", factIds: ["skill"], category: "Programming" }],
  languages: [{ text: "Ўзбек тили, English", factIds: ["language"] }],
  certificates: [],
};

describe("CV exports", () => {
  it("uses real Uzbek month names in both scripts in exported dates", () => {
    expect(cvPeriod("2026-10 – 2026-12", "uz")).toBe("oktabr 2026 – dekabr 2026");
    expect(cvPeriod("2026-10 – 2026-12", "uz_cyrl")).toBe("октябр 2026 – декабр 2026");
    expect(cvPeriod(null, "en")).toBe("");
  });
  it.each(["ats", "modern", "classic"] as const)(
    "%s uses compact contact labels and exact clickable project destinations",
    async (template) => {
      const pdf = await getDocumentProxy(new Uint8Array(await renderCvPdf(cv, "en", template)));
      try {
        expect(pdf.numPages).toBe(1);
        const { text } = await extractText(pdf, { mergePages: true });
        expect(text).toContain("Aziza Ғуломова");
        expect(text).toContain("Ўзбек тили");
        expect(text).toContain("LinkedIn");
        expect(text).toContain("Community planner");
        expect(text).not.toContain("github.com/Aziza/Planner");
        const annotations = await (await pdf.getPage(1)).getAnnotations();
        const targets = annotations.map((item) => item.url ?? item.unsafeUrl);
        for (const target of [
          "mailto:aziza%2Bjobs@example.com",
          "tel:+998901234567",
          "https://www.linkedin.com/in/aziza/?trk=cv#about",
          "https://github.com/Aziza",
          "https://work.example.com/MyProject?ref=CV#demo",
          cv.projects![0]!.url,
        ])
          expect(targets).toContain(target);
        expect(annotations).toHaveLength(6); // No link leaks onto a job title or subsequent bullet.
        const upperText = text.toUpperCase(); // Modern deliberately uses title-case section headings.
        for (const title of ["SUMMARY", "EXPERIENCE", "PROJECTS", "SKILLS"]) expect(upperText).toContain(title);
        expect(upperText.indexOf("SUMMARY")).toBeLessThan(upperText.indexOf("EXPERIENCE"));
        expect(upperText.indexOf("EXPERIENCE")).toBeLessThan(upperText.indexOf("PROJECTS"));
        expect(upperText.indexOf("PROJECTS")).toBeLessThan(upperText.indexOf("SKILLS"));
      } finally {
        await pdf.loadingTask.destroy();
      }
    },
  );

  it("never turns invalid contacts or mismatched platform labels into links", () => {
    for (const contact of [
      { type: "email", value: "https://example.com" },
      { type: "email", value: "me@example.com?subject=other" },
      { type: "phone", value: "123" },
      { type: "github", value: "https://github.com.example.com/person" },
      { type: "telegram", value: "https://example.com/person" },
      { type: "website", value: "https://example.com\\other" },
      { type: "website", value: "javascript:alert(1)" },
      { type: "website", value: "https://user:password@example.com" },
    ])
      expect(cvContact(contact).href).toBeNull();
    expect(cvContact({ type: "telegram", value: "@aziza_jobs" })).toEqual({
      text: "@aziza_jobs",
      href: "https://t.me/aziza_jobs",
    });
  });

  it.each(["ats", "modern", "classic"] as const)(
    "%s wraps dense multilingual content without clipping or orphan headings",
    async (template) => {
      const entries = Array.from({ length: 18 }, (_, index) => ({
        ...cv.experience[0]!,
        factId: String(index),
        title: `Инженер программного обеспечения ${index}`,
        company: "Компания с длинным названием",
        period: "2020-01 – 2026-09",
        location: "Ташкент, Узбекистан",
        bullets: Array.from({ length: 3 }, (_, bullet) => ({
          text: `Entry-${index}-${bullet}. ${"Разрабатывала полезные инструменты и помогала коллегам. ".repeat(3)}`,
          factIds: [String(index)],
        })),
      }));
      const longLink = `https://example.com/${"repository".repeat(20)}?ref=CV#demo`;
      const pdf = await getDocumentProxy(
        new Uint8Array(
          await renderCvPdf(
            {
              ...cv,
              contacts: [{ type: "website", value: longLink }],
              experience: entries,
              education: [
                {
                  text: "University",
                  title: "Bachelor of Engineering",
                  institution: "University",
                  factIds: ["education"],
                  details: ["Graduated with honours"],
                },
              ],
            },
            "ru",
            template,
          ),
        ),
      );
      try {
        expect(pdf.numPages).toBeGreaterThan(1);
        expect(pdf.numPages).toBeLessThan(10);
        const { text } = await extractText(pdf, { mergePages: true });
        for (let index = 0; index < 18; index++)
          for (let bullet = 0; bullet < 3; bullet++) expect(text).toContain(`Entry-${index}-${bullet}`);
        for (let number = 1; number <= pdf.numPages; number++) {
          const page = await pdf.getPage(number);
          const items = (await page.getTextContent()).items.filter(
            (item): item is typeof item & { str: string; transform: number[]; width: number } => "str" in item && !!item.str.trim(),
          );
          expect(items.length).toBeGreaterThan(0);
          expect(["ОПЫТ РАБОТЫ", "ОБРАЗОВАНИЕ", "ПРОЕКТЫ", "НАВЫКИ"]).not.toContain(items.at(-1)?.str);
          for (const item of items) {
            expect(item.transform[4]).toBeGreaterThanOrEqual(31);
            expect(item.transform[4]! + item.width).toBeLessThan(565);
            expect(item.transform[5]).toBeGreaterThan(31);
            expect(item.transform[5]).toBeLessThan(820);
          }
          for (const annotation of await page.getAnnotations()) {
            expect(annotation.rect[0]).toBeGreaterThanOrEqual(31);
            expect(annotation.rect[2]).toBeLessThan(565);
          }
        }
      } finally {
        await pdf.loadingTask.destroy();
      }
    },
  );
});
