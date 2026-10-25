import { describe, expect, it } from "vitest";
import { attachProjectLinks, cvLayout } from "../src/lib/cv-layout.js";
import { requiredCvLanguage, selectMaterialLanguage } from "../src/lib/material-language.js";
import { readDocument } from "../src/modules/profile/cv.js";
import { renderCvPdf } from "../src/modules/applications/pdf.js";
import { translatedCv, validateCvCoverage, validateCheckedCvCoverage } from "../src/modules/applications/materials.js";
import type { ApplicationMaterials } from "../src/db/schema.js";

const base: ApplicationMaterials["cv"] = {
  fullName: "Aziza",
  headline: "Engineer",
  location: "Tashkent",
  contacts: [
    { type: "github", value: "https://github.com/Aziza/memory_service?ref=cv#demo" },
    { type: "github", value: "https://github.com/Aziza" },
  ],
  summary: null,
  experience: [
    {
      factId: "job",
      title: "Engineer",
      company: "Meridian",
      period: "2024 – present",
      bullets: [{ text: "Built tools.", factIds: ["job"] }],
    },
  ],
  projects: [
    {
      factId: "project",
      title: "Long-Term Memory Service",
      company: null,
      period: null,
      bullets: [{ text: "Created a memory service.", factIds: ["project"] }],
    },
  ],
  volunteering: [],
  skills: [{ text: "Python", factIds: ["skill"], category: "Programming" }],
  education: [
    {
      text: "BSc, University",
      title: "BSc",
      institution: "University",
      period: "2020",
      details: ["Coursework: Mathematics"],
      factIds: ["education"],
    },
  ],
  certificates: [{ text: "Engineering certificate", factIds: ["certificate"] }],
  achievements: [],
  languages: [{ text: "English — advanced", factIds: ["language"] }],
};
const ids = new Map([
  ...["job", "project", "skill", "education", "certificate", "language"].map((id, index) => [`F${index}`, id] as const),
]);
const translated: Parameters<typeof translatedCv>[1] = {
  headline: "Инженер",
  location: "Ташкент",
  summary: null,
  experience: [{ fact: "F0", title: "Инженер", location: null, bullets: [{ text: "Создавала инструменты.", facts: ["F0"] }] }],
  projects: [
    { fact: "F1", title: "Сервис долговременной памяти", location: null, bullets: [{ text: "Создала сервис памяти.", facts: ["F1"] }] },
  ],
  volunteering: [],
  education: [{ fact: "F3", text: "Бакалавриат, University", title: "Бакалавриат", details: ["Дисциплины: математика"] }],
  skills: [{ text: "Python", category: "Программирование", facts: ["F2"] }],
  languages: [{ text: "Английский — продвинутый", facts: ["F5"] }],
  certificates: [{ text: "Сертификат инженера", facts: ["F4"] }],
  achievements: [],
  message: { subject: null, body: "Здравствуйте!" },
};

describe("CV language and complete translation", () => {
  it("distinguishes employer CV instructions from language proficiency", () => {
    for (const text of [
      "Send your CV in English.",
      "Резюме на английском языке",
      "Ingliz tilidagi rezyume yuboring",
      "An English-language resume is required.",
    ])
      expect(requiredCvLanguage(text)).toBe("en");
    expect(requiredCvLanguage("Fluent English is required. Russian is a plus.")).toBeNull();
    expect(requiredCvLanguage("Use Python for an English speech model")).toBeNull();
  });
  it("prioritizes user choice, employer instruction, job language, source CV, then UI locale", () => {
    const args = {
      description: "Резюме на английском языке",
      postLanguage: "ru",
      sourceText: "Experience: Software engineer. Built tools and services.",
      locale: "uz" as const,
    };
    expect(selectMaterialLanguage(args)).toBe("en");
    expect(selectMaterialLanguage({ ...args, choice: "ru" })).toBe("ru");
    expect(selectMaterialLanguage({ ...args, description: "", postLanguage: "ru" })).toBe("ru");
    expect(selectMaterialLanguage({ ...args, description: "", postLanguage: null })).toBe("en");
    expect(selectMaterialLanguage({ ...args, description: "", postLanguage: null, sourceText: "" })).toBe("uz");
    expect(selectMaterialLanguage({ ...args, description: "", postLanguage: "uz_cyrl" })).toBe("uz_cyrl");
  });
  it("translates every CV section while preserving exact source URLs, companies and dates", () => {
    const linked = attachProjectLinks(base, [{ label: "Long-Term Memory Service", url: base.contacts[0]!.value }]);
    validateCvCoverage(linked, translated, ids);
    const cv = translatedCv(linked, translated, ids);
    expect(cv.projects![0]!.url).toBe(base.contacts[0]!.value);
    expect(cv.projects![0]!.bullets[0]!.text).toBe("Создала сервис памяти.");
    expect(cv.experience[0]!.company).toBe("Meridian");
    expect(cv.experience[0]!.period).toBe("2024 – present");
    expect(cv.education[0]!.details).toEqual(["Дисциплины: математика"]);
    expect(cv.education[0]!.institution).toBe("University");
    expect(cv.skills[0]!.category).toBe("Программирование");
    expect(cv.languages[0]!.text).toBe("Английский — продвинутый");
    expect(cv.certificates[0]!.text).toBe("Сертификат инженера");
  });
  it("rejects omitted sections and empty job headings instead of falling back to untranslated text", () => {
    for (const data of [
      { ...translated, projects: [] },
      { ...translated, languages: [] },
      { ...translated, certificates: [] },
      { ...translated, skills: [] },
      { ...translated, experience: [{ ...translated.experience[0]!, bullets: [] }] },
      { ...translated, education: [{ ...translated.education[0]!, details: [] }] },
    ])
      expect(() => validateCvCoverage(base, data, ids)).toThrow("omitted source content");
    expect(() =>
      validateCvCoverage(
        base,
        { ...translated, projects: [{ ...translated.projects[0]!, bullets: [{ text: "Created a memory service.", facts: ["F1"] }] }] },
        ids,
        "ru",
      ),
    ).toThrow("English prose untranslated");
    expect(() => validateCvCoverage(base, { ...translated, headline: "Full-Stack AI Engineer" }, ids, "ru")).toThrow(
      "English headline untranslated",
    );
    expect(() => validateCvCoverage(base, { ...translated, headline: "Full-Stack AI-инженер" }, ids, "ru")).not.toThrow();
  });
  it("rejects sections or education details lost during claim checking", () => {
    const complete = translatedCv(base, translated, ids);
    expect(() => validateCheckedCvCoverage(base, complete)).not.toThrow();
    for (const checked of [
      { ...complete, education: [] },
      { ...complete, skills: [] },
      { ...complete, languages: [] },
      { ...complete, certificates: [] },
      { ...complete, education: [{ ...complete.education[0]!, details: [] }] },
    ])
      expect(() => validateCheckedCvCoverage(base, checked)).toThrow("No supported translated content");
  });
});

describe("project link placement", () => {
  it("keeps explicit project URLs and recognizes exact repository names without guessing", () => {
    const input = {
      contacts: [{ type: "github", value: "https://github.com/aziza/community-planner" }],
      experience: [],
      projects: [{ title: "Community Planner" }],
    };
    expect(attachProjectLinks(input).projects[0]).toMatchObject({ url: input.contacts[0]!.value });
    const explicit = { ...input, projects: [{ title: "Community Planner", url: "https://work.example.com/demo?ref=cv#demo" }] };
    expect(attachProjectLinks(explicit, [{ label: "Community Planner", url: input.contacts[0]!.value }]).projects[0]!.url).toBe(
      explicit.projects[0]!.url,
    );
    const ambiguous = {
      ...input,
      contacts: [...input.contacts, { type: "github", value: "https://github.com/another/community-planner" }],
    };
    expect(attachProjectLinks(ambiguous).projects[0]).not.toHaveProperty("url");
  });
  it("keeps repositories out of the header and binds only exact confirmed title destinations", () => {
    const linked = attachProjectLinks(base, [{ label: "Long-Term Memory Service", url: base.contacts[0]!.value }]);
    const layout = cvLayout(linked);
    expect(layout.headerContacts.map((c) => c.value)).toEqual([base.contacts[1]!.value]);
    expect(layout.additionalContacts).toEqual([]);
    expect(
      attachProjectLinks(base, [{ label: "Long-Term Memory Service", url: "https://github.com/other/wrong" }]).projects![0]!.url,
    ).toBeUndefined();
    expect(cvLayout(base).additionalContacts).toHaveLength(1); // Unknown association is preserved, not guessed.
  });
  it("recovers visible anchor names from PDF annotations for future imports and older originals", async () => {
    const linked = attachProjectLinks(base, [{ label: "Long-Term Memory Service", url: base.contacts[0]!.value }]);
    const read = await readDocument(await renderCvPdf(linked, "en"), "application/pdf");
    expect(read.linkTargets).toContainEqual({ label: "Long-Term Memory Service", url: base.contacts[0]!.value });
    expect(read.text).not.toContain("memory_service");
  });
});
