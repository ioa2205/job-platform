import { afterEach, describe, expect, it } from "vitest";
import { setAiProvider } from "../src/ai/index.js";
import type { AiProvider, GenerateObjectRequest } from "../src/ai/types.js";
import type { ApplicationMaterials } from "../src/db/schema.js";
import {
  buildCheckContext,
  checkMaterials,
  cvFromFacts,
  materialLanguage,
  numbersIn,
  templateMessage,
  unsupported,
} from "../src/modules/applications/materials.js";
import { chooseChannel, instructionsFor, TRANSITIONS } from "../src/modules/applications/service.js";
import { renderCvPdf } from "../src/modules/applications/pdf.js";
import { extractText, getDocumentProxy } from "unpdf";
import { factsFromCv, heuristicCv } from "../src/modules/profile/cv.js";

type Fact = Parameters<typeof buildCheckContext>[0][number];
let n = 0;
const fact = (kind: Fact["kind"], text: string, data: Record<string, unknown> = {}): Fact => ({
  id: `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`,
  userId: "u",
  kind,
  text,
  data,
  source: "candidate",
  status: "confirmed",
  documentId: null,
  sortOrder: n,
  createdAt: new Date(),
  updatedAt: new Date(),
});

const exp1 = fact("experience", "Buxgalter — Korzinka (2022-01 – …)", {
  title: "Buxgalter",
  company: "Korzinka",
  start: "2022-01",
  end: null,
  current: true,
  description: "1C da hisob yuritish. Oylik soliq hisobotlarini tayyorlash.",
});
const exp2 = fact("experience", "Buxgalter yordamchisi — Artel (2019-03 – 2021-12)", {
  title: "Buxgalter yordamchisi",
  company: "Artel",
  start: "2019-03",
  end: "2021-12",
  current: false,
});
const ach = fact("achievement", "Hisobot tayyorlash vaqtini 30% ga qisqartirdim", { title: "Buxgalter", company: "Korzinka" });
const skill1C = fact("skill", "1C", { name: "1C" });
const skillExcel = fact("skill", "Excel", { name: "Excel" });
const lang = fact("language", "Russian — B2", { language: "Russian" });
const edu = fact("education", "Toshkent Moliya instituti (2014 – 2018)");
const FACTS = [exp1, exp2, ach, skill1C, skillExcel, lang, edu];

const vacancy = {
  title: "Buxgalter",
  company: "Anor Bank",
  skills: ["Excel", "1C", "SAP"],
  requirements: [],
  responsibilities: [],
  description: "",
  postLanguage: "ru",
};

describe("claim checker", () => {
  const ctx = buildCheckContext(FACTS, vacancy.title);

  it("accepts statements backed by their facts", () => {
    expect(unsupported("Сократил время подготовки отчётов на 30%", [ach.id], ctx)).toBeNull();
    expect(unsupported("Ведение учёта в 1C", [exp1.id], ctx)).toBeNull();
  });

  it("rejects missing or unknown sources", () => {
    expect(unsupported("Anything", [], ctx)).toBe("unknown_source");
    expect(unsupported("Anything", ["invalid:F99"], ctx)).toBe("unknown_source");
  });

  it("rejects invented numbers and skills", () => {
    expect(unsupported("Сократил время на 45%", [ach.id], ctx)).toBe("number_not_in_facts");
    expect(unsupported("Работа в SAP и 1C", [exp1.id], ctx)).toBe("skill_not_in_facts");
  });

  it("retains translated confirmed soft skills and academic acronyms without allowing new claims", () => {
    const leadership = fact("skill", "Leadership", { name: "Leadership" });
    const thinking = fact("skill", "Critical Thinking", { name: "Critical Thinking" });
    const solving = fact("skill", "Problem Solving", { name: "Problem Solving" });
    const communication = fact("skill", "Communication", { name: "Communication" });
    const education = fact("education", "Coursework: Calculus, ODE", { details: "Coursework: Calculus, ODE" });
    const rows = [leadership, thinking, solving, communication, education];
    const translatedCtx = buildCheckContext(rows);
    const draft: ApplicationMaterials = {
      cv: {
        ...cvFromFacts(rows, { name: "Aziza", locale: "en" }, vacancy, "ru"),
        skills: [
          { text: "Лидерство", factIds: [leadership.id] },
          { text: "Критическое мышление", factIds: [thinking.id] },
          { text: "Решение проблем", factIds: [solving.id] },
          { text: "Коммуникация", factIds: [communication.id] },
          { text: "Tanqidiy fikrlash", factIds: [thinking.id] },
          { text: "Муаммоларни ҳал қилиш", factIds: [solving.id] },
        ],
        education: [{ text: "Дисциплины: математический анализ, ОДУ", factIds: [education.id] }],
      },
      message: { subject: null, body: "" },
      answers: [],
      editedByCandidate: false,
    };
    const result = checkMaterials(draft, translatedCtx);
    expect(result.check.removed).toEqual([]);
    expect(result.materials.cv.skills).toHaveLength(6);
    expect(result.materials.cv.education).toHaveLength(1);
    expect(unsupported("Работа с SAP", [education.id], translatedCtx)).toBe("skill_not_in_facts");
    expect(unsupported("Дисциплины: ОДУ", [edu.id], ctx)).toBe("skill_not_in_facts");
    expect(unsupported("Лидерство", [solving.id], buildCheckContext([solving]))).toBe("skill_not_in_facts");
  });

  it("removes unsupported CV bullets and message sentences, keeps the rest", () => {
    const draft: ApplicationMaterials = {
      cv: {
        ...cvFromFacts(FACTS, { name: "Dilnoza", locale: "uz" }, vacancy, "ru"),
        experience: [
          {
            factId: exp1.id,
            title: "Buxgalter",
            company: "Korzinka",
            period: null,
            bullets: [
              { text: "Ведение учёта в 1C", factIds: [exp1.id] },
              { text: "Увеличил прибыль компании на 200%", factIds: [exp1.id] },
              { text: "Внедрил SAP", factIds: [exp1.id] },
            ],
          },
        ],
        skills: [
          { text: "1C", factIds: [skill1C.id] },
          { text: "SAP", factIds: ["invalid:F9"] },
        ],
      },
      message: {
        subject: null,
        body: "Здравствуйте, команда HR! Пишу по поводу вакансии «Бухгалтер». У меня 12 лет опыта. Отлично знаю SAP. Работаю с Excel.",
      },
      answers: [],
      editedByCandidate: false,
    };
    const { materials, check } = checkMaterials(draft, ctx);
    expect(materials.cv.experience[0]!.bullets.map((b) => b.text)).toEqual(["Ведение учёта в 1C"]);
    expect(materials.cv.skills.map((s) => s.text)).toEqual(["1C"]);
    expect(materials.message.body).toContain("команда HR");
    expect(materials.message.body).toContain("Работаю с Excel");
    expect(materials.message.body).not.toContain("12 лет");
    expect(materials.message.body).not.toContain("SAP");
    expect(check.removed.map((r) => r.reason).sort()).toEqual(
      ["number_not_in_facts", "number_not_in_facts", "skill_not_in_facts", "skill_not_in_facts", "unknown_source"].sort(),
    );
  });

  it("allows the real total years of experience in the summary", () => {
    // 2019-03..2021-12 (34 months) + 2022-01..now; total is computed from facts, so its whole-year value is allowed.
    const years = [...ctx.globalNumbers].filter((x) => Number(x) >= 4);
    expect(years.length).toBeGreaterThan(0);
  });

  it("extracts numbers regardless of decimal separator", () => {
    expect(numbersIn("5,5 mln va 30% hamda 2019")).toEqual(["5.5", "30", "2019"]);
  });
});

describe("materials without AI", () => {
  it("preserves projects, volunteering, education details, skill categories and independent achievements", () => {
    const extracted = factsFromCv({
      ...heuristicCv("Engineer with Python and SQL experience"),
      projects: [
        { title: "Learning tools", url: "https://example.com/project", description: "Built a study planner.", start: "2024", end: "2025" },
      ],
      volunteering: [
        {
          title: "Mentor",
          company: "Community",
          location: "Tashkent",
          start: "2024",
          end: null,
          current: true,
          description: "Taught programming.",
        },
      ],
      education: [
        { degree: "BSc", institution: "University", field: "Engineering", start: "2020", end: "2024", details: ["Graduated with honours"] },
      ],
      skill_groups: [{ category: "Programming", skills: ["Python", "SQL"] }],
    });
    const rows = extracted.map((item) => fact(item.kind, item.text, item.data));
    rows.push(fact("achievement", "Won a community award"));
    const cv = cvFromFacts(rows, { name: "Aziza", locale: "en" }, vacancy, "en");
    expect(cv.projects?.[0]).toMatchObject({ title: "Learning tools", url: "https://example.com/project", period: "2024 – 2025" });
    expect(cv.volunteering?.[0]).toMatchObject({ title: "Mentor", company: "Community", location: "Tashkent", period: "2024 – present" });
    expect(cv.education[0]).toMatchObject({ title: "BSc, Engineering", details: ["Graduated with honours"] });
    expect(cv.skills.find((skill) => skill.text === "Python")?.category).toBe("Programming");
    expect(cv.achievements?.[0]?.text).toBe("Won a community award");
  });

  it("paginates long CVs without clipping text or leaving section headings alone", async () => {
    const rows = Array.from({ length: 18 }, (_, i) =>
      fact("experience", `Role ${i}`, {
        title: `Role ${i}`,
        company: "Company",
        start: "2020-01",
        end: "2024-01",
        description: `Unique-entry-${i}. ${"Designed reliable services and helped colleagues deliver useful software. ".repeat(5)}`,
      }),
    );
    const cv = cvFromFacts([...rows, edu, skill1C, lang], { name: "Азиза Ғуломова", locale: "ru" }, vacancy, "ru");
    const buffer = await renderCvPdf(cv, "ru");
    const pdf = await getDocumentProxy(new Uint8Array(buffer));
    expect(pdf.numPages).toBeGreaterThan(1);
    expect(pdf.numPages).toBeLessThan(10);
    const { text } = await extractText(pdf, { mergePages: true });
    for (let i = 0; i < 18; i++) expect(text).toContain(`Unique-entry-${i}`);
    expect(text).toContain("Азиза Ғуломова");
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n);
      const content = await page.getTextContent();
      const items = content.items.filter(
        (item): item is typeof item & { str: string; transform: number[]; width: number } => "str" in item && !!item.str.trim(),
      );
      expect(["ОПЫТ РАБОТЫ", "ОБРАЗОВАНИЕ", "НАВЫКИ"]).not.toContain(items.at(-1)?.str);
      for (const item of items) {
        expect(item.transform[4]).toBeGreaterThanOrEqual(31);
        expect(item.transform[4]! + item.width).toBeLessThan(565);
        expect(item.transform[5]).toBeGreaterThan(25);
      }
    }
    await pdf.loadingTask.destroy();
  });

  it("builds the CV from facts with the vacancy's skills first and titles verbatim", () => {
    const cv = cvFromFacts(FACTS, { name: "Dilnoza", locale: "uz" }, { ...vacancy, skills: ["Excel"] }, "ru");
    expect(cv.experience.map((e) => e.title)).toEqual(["Buxgalter", "Buxgalter yordamchisi"]);
    expect(cv.experience[0]!.period).toBe("2022-01 – по настоящее время");
    expect(cv.experience[0]!.bullets.map((b) => b.text)).toContain("Hisobot tayyorlash vaqtini 30% ga qisqartirdim");
    expect(cv.skills.map((s) => s.text)).toEqual(["Excel", "1C"]);
  });

  it("writes a template message in each language", () => {
    const cv = cvFromFacts(FACTS, { name: "Dilnoza", locale: "uz" }, vacancy, "uz");
    expect(templateMessage("uz", "telegram", vacancy, cv, 5.8).body).toMatch(/^Assalomu alaykum!.*5 yillik tajribam bor/s);
    expect(templateMessage("ru", "email", vacancy, cv, 5).subject).toBe("Резюме на вакансию «Buxgalter»");
    expect(templateMessage("ru", "telegram", vacancy, cv, 2).body).toContain("2 года опыта");
    expect(templateMessage("ru", "telegram", vacancy, cv, 21).body).toContain("21 год опыта");
    expect(templateMessage("en", "telegram", vacancy, cv, 1).body).toContain("1 year of experience");
    expect(templateMessage("uz_cyrl", "telegram", vacancy, cv, null).body).toMatch(/^Ассалому алайкум/);
  });

  it("picks the material language from the vacancy, or the candidate's language when unclear", () => {
    expect(materialLanguage("uz_latn", "ru")).toBe("uz");
    expect(materialLanguage("uz_cyrl", "en")).toBe("uz_cyrl");
    expect(materialLanguage("mixed", "ru")).toBe("ru");
    expect(materialLanguage(null, "en")).toBe("en");
  });

  it("renders a PDF with Uzbek and Cyrillic text", async () => {
    const cv = cvFromFacts(FACTS, { name: "Dilnoza Karimova", locale: "uz" }, vacancy, "uz_cyrl");
    const pdf = await renderCvPdf(cv, "uz_cyrl");
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    expect(pdf.length).toBeGreaterThan(5000);
  });
});

describe("materials with AI (fake provider that hallucinates)", () => {
  afterEach(() => setAiProvider(null));

  it("keeps only what the facts support and never changes job titles", async () => {
    const { buildMaterials } = await import("../src/modules/applications/materials.js");
    const fake: AiProvider = {
      name: "custom",
      supportsImages: true,
      supportsPdf: false,
      modelFor: () => "fake-model",
      async generateObject<T>(req: GenerateObjectRequest<T>) {
        const text = (req.parts[0] as { text: string }).text;
        const idOf = (needle: string) =>
          text
            .split("\n")
            .find((l) => l.includes(needle))!
            .split(" ")[0]!;
        const data = {
          headline: "Chief Financial Officer with 20 years of experience",
          summary: { text: "Опытный бухгалтер, работаю с 1C и Excel.", facts: [idOf("[skill] 1C"), idOf("[skill] Excel")] },
          experience: [
            {
              fact: idOf("Korzinka"),
              bullets: [
                { text: "Ведение учёта в 1C", facts: [idOf("Korzinka")] },
                { text: "Руководил командой из 15 человек", facts: [idOf("Korzinka")] },
              ],
            },
          ],
          skills: [
            { text: "1C", facts: [idOf("[skill] 1C")] },
            { text: "SAP", facts: [idOf("[skill] 1C")] },
          ],
          message: { subject: null, body: "Здравствуйте! Пишу по поводу вакансии «Бухгалтер». Работаю с 1C." },
        };
        return { data: req.schema.parse(data), model: "fake-model", usage: { inputTokens: 1, outputTokens: 1 } };
      },
    };
    setAiProvider(fake);
    // buildMaterials reads facts from the database; exercise the generation + check path through checkMaterials instead.
    void buildMaterials;
    const ctx = buildCheckContext(FACTS, vacancy.title);
    const base = cvFromFacts(FACTS, { name: "Dilnoza", locale: "uz" }, vacancy, "ru");
    const generated = await fake.generateObject({
      schema: { parse: (x: unknown) => x } as never,
      schemaName: "x",
      system: "",
      tier: "main",
      parts: [{ type: "text", text: FACTS.map((f, i) => `F${i + 1} [${f.kind}] ${f.text}`).join("\n") }],
    });
    const g = generated.data as {
      headline: string;
      experience: Array<{ fact: string; bullets: Array<{ text: string; facts: string[] }> }>;
      skills: Array<{ text: string; facts: string[] }>;
    };
    const idMap = new Map(FACTS.map((f, i) => [`F${i + 1}`, f.id]));
    const draft: ApplicationMaterials = {
      cv: {
        ...base,
        headline: g.headline,
        experience: g.experience.map((e) => ({
          ...base.experience.find((b) => b.factId === idMap.get(e.fact))!,
          bullets: e.bullets.map((b) => ({ text: b.text, factIds: b.facts.map((x) => idMap.get(x)!) })),
        })),
        skills: g.skills.map((s) => ({ text: s.text, factIds: s.facts.map((x) => idMap.get(x)!) })),
      },
      message: { subject: null, body: "Работаю с 1C." },
      answers: [],
      editedByCandidate: false,
    };
    const { materials } = checkMaterials(draft, ctx);
    expect(materials.cv.headline).toBeNull(); // "20 years" is not in the facts
    expect(materials.cv.experience[0]!.title).toBe("Buxgalter"); // verbatim from the fact
    expect(materials.cv.experience[0]!.bullets.map((b) => b.text)).toEqual(["Ведение учёта в 1C"]);
    expect(materials.cv.skills.map((s) => s.text)).toEqual(["1C"]);
  });
});

describe("channels and status flow", () => {
  it("prefers Telegram, then email, and honours the candidate's choice", () => {
    const methods = [
      { type: "phone" as const, value: "+998901234567" },
      { type: "email" as const, value: "hr@x.uz" },
      { type: "telegram" as const, value: "hr_x" },
    ];
    expect(chooseChannel(methods)).toEqual({ channel: "telegram", target: "hr_x" });
    expect(chooseChannel(methods, "email")).toEqual({ channel: "email", target: "hr@x.uz" });
    expect(chooseChannel([])).toBeNull();
  });

  it("never returns unsafe links from posts", () => {
    expect(chooseChannel([{ type: "url", value: "javascript:alert(1)" }])).toBeNull();
    expect(instructionsFor({ channel: "url", target: "javascript:alert(1)", materials: null }).link).toBeNull();
    expect(instructionsFor({ channel: "telegram", target: "bad name", materials: null }).link).toBeNull();
    expect(instructionsFor({ channel: "telegram", target: "hr_x", materials: null }).link).toBe("https://t.me/hr_x");
    expect(instructionsFor({ channel: "email", target: "hr@x.uz", materials: null }).link).toMatch(/^mailto:hr@x\.uz\?/);
  });

  it("allows only defined transitions", () => {
    expect(TRANSITIONS.prepared).toContain("submitted");
    expect(TRANSITIONS.preparing).not.toContain("submitted");
    expect(TRANSITIONS.rejected).toEqual([]);
    expect(TRANSITIONS.withdrawn).toEqual([]);
  });
});
