/**
 * The writing assistant's code (HIRING_PLAN.md H2), without a database: the rule codes with uz, ru and en samples,
 * the checks on the model's check and draft, the content version, and splitting old requirement lists.
 */
import { describe, expect, it } from "vitest";
import type { PostingContent } from "../src/db/schema.js";
import {
  checkModelSuggestions,
  contentHash,
  partsOf,
  riskySentences,
  ruleSuggestions,
  type RuleContext,
} from "../src/modules/employers/assistant/check.js";
import { checkDraft, type DraftOutput } from "../src/modules/employers/assistant/draft.js";
import { cleanContent, PostingContentSchema, splitRequirements } from "../src/modules/employers/posting-content.js";
import { assistFor, openSuggested } from "../src/modules/employers/posting-assist.js";

const LONG =
  "Oila Market do‘konlar tarmog‘iga tajribali buxgalter kerak. Birlamchi hujjatlar, 1C da hisob yuritish va oylik hisobotlar. " +
  "Jamoamiz do‘stona, ish joyi metro yonida. Har oy o‘z vaqtida maosh, rasmiy ishga joylashish va bepul tushlik bor. " +
  "Sizdan aniqlik va hisobotlarni muddatida topshirish talab qilinadi.";

const GOOD: PostingContent = {
  title: "Buxgalter",
  description: LONG,
  responsibilities: ["1C da hisob yuritish", "Oylik hisobotlarni tayyorlash"],
  mustHaves: ["2 yil buxgalterlik tajribasi", "1C:Buxgalteriya"],
  niceToHaves: ["Rus tili"],
  salaryMin: 7_000_000,
  salaryMax: 9_000_000,
  salaryCurrency: "UZS",
  salaryPeriod: "month",
  city: "Tashkent",
  workFormat: "office",
};
const CTX: RuleContext = { companyName: "Oila Market", market: null, duplicateOf: null };
const codes = (c: PostingContent, ctx: Partial<RuleContext> = {}) => ruleSuggestions(c, { ...CTX, ...ctx }).map((s) => s.code);

describe("rule codes", () => {
  it("finds nothing to say about a complete vacancy", () => {
    expect(codes(GOOD)).toEqual([]);
  });

  it("pay: missing, and below the market's lower quarter after converting currency and period", () => {
    expect(codes({ ...GOOD, salaryMin: null, salaryMax: null })).toEqual(["salary_missing"]);
    const missing = ruleSuggestions({ ...GOOD, salaryMin: null, salaryMax: null, salaryNegotiable: true }, CTX)[0]!;
    expect(missing).toMatchObject({ code: "salary_missing", severity: "improve" });
    const market = { sample: 40, p25: 6_000_000, median: 7_500_000, p75: 9_000_000 };
    expect(codes({ ...GOOD, salaryMin: 3_000_000, salaryMax: 4_000_000 }, { market })).toEqual(["salary_below_market"]);
    expect(codes(GOOD, { market })).toEqual([]);
    // $300 a month is below 6 mln so'm; $50 a day (22 days) is above it.
    expect(codes({ ...GOOD, salaryMin: null, salaryMax: 300, salaryCurrency: "USD" }, { market })).toContain("salary_below_market");
    expect(codes({ ...GOOD, salaryMin: null, salaryMax: 50, salaryCurrency: "USD", salaryPeriod: "day" }, { market })).not.toContain(
      "salary_below_market",
    );
    const below = ruleSuggestions({ ...GOOD, salaryMax: 4_000_000, salaryMin: null }, { ...CTX, market })[0]!;
    expect(below.params).toEqual({ p25: 6_000_000, median: 7_500_000, sample: 40 });
  });

  it("place and must-haves", () => {
    expect(codes({ ...GOOD, city: null })).toEqual(["no_city"]);
    expect(codes({ ...GOOD, city: null, workFormat: "remote" })).toEqual([]);
    expect(codes({ ...GOOD, mustHaves: [] })).toEqual(["no_must_haves"]);
    const seven = ["Excel", "1C", "Word", "Soliq", "Hisobot", "Kassa", "Ombor"];
    expect(codes({ ...GOOD, mustHaves: seven })).toEqual(["too_many_must_haves"]);
    expect(codes({ ...GOOD, mustHaves: seven.slice(0, 6) })).toEqual([]);
  });

  it("compound must-haves in uz, ru and en", () => {
    for (const line of [
      "1C, Excel, Word va soliq hisobotlari",
      "Знание 1С, Excel и Word",
      "SQL, Python and Excel",
      "Ўқиш, ёзиш ва ҳисоблаш",
    ]) {
      const found = ruleSuggestions({ ...GOOD, mustHaves: ["Rus tili", line] }, CTX);
      expect(
        found.map((s) => [s.code, s.index]),
        line,
      ).toEqual([["compound_must_have", 1]]);
    }
    expect(partsOf("1C va Excel")).toBe(2);
    expect(partsOf("Опыт работы в продажах от 2 лет")).toBe(1);
  });

  it("asks for too much experience in a junior job, in uz, ru and en", () => {
    for (const title of [
      "Junior buxgalter",
      "Stajyor dasturchi",
      "Младший бухгалтер",
      "Стажёр-аналитик",
      "Assistant manager",
      "Ёрдамчи ҳисобчи",
    ]) {
      expect(codes({ ...GOOD, title, experienceYearsMin: 3 }), title).toEqual(["experience_high_for_junior"]);
      expect(codes({ ...GOOD, title, experienceYearsMin: 1 }), title).toEqual([]);
    }
    expect(codes({ ...GOOD, title: "Bosh buxgalter", experienceYearsMin: 5 })).toEqual([]);
  });

  it("points out exclusionary wording in every field and proposes the line without it (uz, ru, en)", () => {
    const c: PostingContent = {
      ...GOOD,
      description: `${LONG} Faqat qizlar, 20-25 yosh.`,
      mustHaves: ["Только девушки до 30 лет", "1C:Buxgalteriya"],
      niceToHaves: ["Women only, aged 20-30"],
    };
    const found = ruleSuggestions(c, CTX).filter((s) => s.code === "exclusionary_wording");
    expect(found.map((s) => s.field)).toEqual(expect.arrayContaining(["description", "mustHaves", "niceToHaves"]));
    expect(found.every((s) => s.severity === "important")).toBe(true);
    expect(found.find((s) => s.field === "description")!.replacement).toBeNull();
    const mustHave = found.find((s) => s.field === "mustHaves")!;
    expect(mustHave.index).toBe(0);
    expect(mustHave.params?.phrase).toBeTruthy();
    // Ids are unique, so dismissing one never hides another.
    expect(new Set(found.map((s) => s.id)).size).toBe(found.length);
  });

  it("contacts and warning signs in the text (uz, ru, en)", () => {
    for (const extra of ["Telefon: +998 90 123 45 67", "Пишите в @oila_hr", "Apply at https://example.uz/jobs"]) {
      expect(codes({ ...GOOD, description: `${LONG} ${extra}` }), extra).toContain("contacts_in_text");
    }
    for (const extra of [
      "Ishga kirish uchun oldindan to'lov qilish kerak.",
      "Нужна предоплата за обучение.",
      "A registration fee is required.",
    ]) {
      expect(codes({ ...GOOD, description: `${LONG} ${extra}` }), extra).toContain("risk_words");
    }
  });

  it("short description, no duties, and a live vacancy with the same title", () => {
    expect(codes({ ...GOOD, description: "Buxgalter kerak. 1C bilishi shart. Toshkent." })).toEqual(["short_description"]);
    expect(codes({ ...GOOD, responsibilities: [] })).toEqual(["no_duties"]);
    expect(codes(GOOD, { duplicateOf: "Buxgalter" })).toEqual(["duplicate_live"]);
  });

  it("highlights risky sentences for an admin", () => {
    const c = { ...GOOD, description: `${LONG} Нужна предоплата за обучение. Faqat yigitlar.` };
    expect(riskySentences(c)).toEqual(["Нужна предоплата за обучение.", "Faqat yigitlar."]);
    expect(riskySentences(GOOD)).toEqual([]);
  });
});

describe("the model's check", () => {
  it("keeps only suggestions that point at a real line, fit their code and invent nothing", () => {
    const c: PostingContent = { ...GOOD, mustHaves: ["Mas'uliyatli", "1C:Buxgalteriya"], responsibilities: ["Hujjatlar bilan ishlash"] };
    const out = checkModelSuggestions(c, {
      suggestions: [
        { code: "soft_skill_must_have", field: "mustHaves", index: 0, message: "Bu fazilat CV da ko‘rinmaydi.", replacement: "x" },
        {
          code: "duty_vague",
          field: "responsibilities",
          index: 0,
          message: "Aniqroq yozing.",
          replacement: "Birlamchi hujjatlarni 1C ga kiritish",
        },
        // Wrong field for the code, a line that does not exist, a rewrite with a new number, exclusionary wording.
        { code: "duty_vague", field: "mustHaves", index: 1, message: "x", replacement: "y" },
        { code: "requirement_unclear", field: "mustHaves", index: 9, message: "x", replacement: "y" },
        { code: "requirement_unclear", field: "mustHaves", index: 1, message: "Versiyani yozing.", replacement: "1C 8.3, 5 yil" },
        { code: "title_unclear", field: "title", index: null, message: "Aniqroq.", replacement: "Buxgalter (faqat ayollar)" },
        // A duplicate of the first valid one.
        { code: "duty_vague", field: "responsibilities", index: 0, message: "Again", replacement: "Hujjatlarni tekshirish" },
      ],
    });
    expect(out.map((s) => [s.code, s.field, s.index ?? null, s.replacement ?? null])).toEqual([
      ["soft_skill_must_have", "mustHaves", 0, null],
      ["duty_vague", "responsibilities", 0, "Birlamchi hujjatlarni 1C ga kiritish"],
    ]);
    expect(out.every((s) => s.severity === "improve" && s.message)).toBe(true);
  });
});

describe("content version", () => {
  it("is the same for the same content in any key order, and changes with any edit", () => {
    const a = contentHash(GOOD);
    expect(contentHash(Object.fromEntries(Object.entries(GOOD).reverse()) as PostingContent)).toBe(a);
    expect(contentHash({ ...GOOD, title: "Bosh buxgalter" })).not.toBe(a);
  });
});

describe("must-haves", () => {
  it("writes requirements from must-haves and nice-to-haves, and never takes them from the client", () => {
    const parsed = PostingContentSchema.parse({ ...GOOD, requirements: ["injected"] });
    const c = cleanContent(parsed);
    expect(c.requirements).toEqual(["2 yil buxgalterlik tajribasi", "1C:Buxgalteriya", "Rus tili"]);
    expect(PostingContentSchema.safeParse({ mustHaves: Array.from({ length: 9 }, (_, i) => `Line ${i}`) }).success).toBe(false);
    expect(PostingContentSchema.safeParse({ niceToHaves: ["x".repeat(201)] }).success).toBe(false);
  });

  it("splits an old list: 8 must-haves, 8 nice-to-haves, the rest kept aside", () => {
    const list = [...Array.from({ length: 18 }, (_, i) => `Line ${i + 1}`), "y".repeat(250)];
    const { mustHaves, niceToHaves, rest } = splitRequirements(list);
    expect(mustHaves).toEqual(list.slice(0, 8));
    expect(niceToHaves).toEqual(list.slice(8, 16));
    expect(rest).toEqual(["y".repeat(250), "Line 17", "Line 18"]);
  });

  it("tracks suggested lines by text: edits elsewhere keep them, a rewrite or removal drops them", () => {
    const content: PostingContent = { mustHaves: ["1C", "Excel"], responsibilities: ["Hisobot"] };
    const assist = { suggested: [{ field: "mustHaves" as const, text: "Excel" }] };
    expect(openSuggested({ content, assist })).toEqual([{ field: "mustHaves", index: 1, text: "Excel" }]);
    const moved = { ...content, mustHaves: ["Excel", "1C", "Word"] };
    expect(openSuggested({ content: moved, assist })).toEqual([{ field: "mustHaves", index: 0, text: "Excel" }]);
    expect(assistFor(assist, { ...content, mustHaves: ["1C", "Excel 2019"] })!.suggested).toEqual([]);
  });
});

// ── Drafts ──────────────────────────────────────────────────────────────────

const NONE = {
  salaryMin: null,
  salaryMax: null,
  salaryCurrency: null,
  salaryPeriod: null,
  salaryNegotiable: null,
  schedule: null,
  workFormat: null,
  city: null,
  address: null,
  experienceYearsMin: null,
  benefits: [],
  contacts: [],
};

function draftOut(overrides: Partial<DraftOutput> = {}, facts: Partial<DraftOutput["facts"]> = {}): DraftOutput {
  return {
    transcript: null,
    title: "Sotuvchi",
    description: "Kiyim do‘koniga sotuvchi kerak.",
    responsibilities: [],
    mustHaves: [],
    niceToHaves: [],
    skills: [],
    languagesRequired: [],
    facts: { ...NONE, ...facts },
    leftOut: [],
    ...overrides,
  };
}

describe("drafts", () => {
  const NOTES = "Chilonzordagi kiyim do‘koniga sotuvchi kerak. Maosh 4-5 mln, 9:00-18:00, tel 90 123 45 67";

  it("keeps facts whose words are in the notes and clears invented ones", () => {
    const { content } = checkDraft(
      draftOut(
        { description: "Kiyim do‘koniga sotuvchi kerak. Maosh 4-5 mln. Oyiga 12 mln gacha bonus." },
        {
          salaryMin: { value: 4_000_000, source: "Maosh 4-5 mln" },
          salaryMax: { value: 5_000_000, source: "4-5 mln" },
          salaryCurrency: { value: "UZS", source: "mln" },
          salaryPeriod: { value: "month", source: "oyiga" },
          city: { value: "Toshkent", source: "Chilonzordagi" },
          schedule: { value: "full_time", source: "9:00-18:00" },
          workFormat: { value: "office", source: "ofisda ishlash" },
          experienceYearsMin: { value: 2, source: "2 yil tajriba" },
          benefits: [
            { text: "Bepul tushlik", source: "bepul tushlik" },
            { text: "Bonuslar", source: "Maosh 4-5 mln" },
          ],
          contacts: [
            { type: "phone", value: "+998901234567", source: "tel 90 123 45 67" },
            { type: "telegram", value: "@shop_hr", source: "tel 90 123 45 67" },
          ],
        },
      ),
      NOTES,
    );
    expect(content).toMatchObject({ salaryMin: 4_000_000, salaryMax: 5_000_000, salaryCurrency: "UZS", schedule: "full_time" });
    // "oyiga", "ofisda ishlash", "2 yil tajriba" and "bepul tushlik" are not in the notes.
    expect(content.salaryPeriod).toBeNull();
    expect(content.workFormat).toBeNull();
    expect(content.experienceYearsMin).toBeNull();
    // A benefit's words must be in the notes, and so must a contact itself, not only words near it.
    expect(content.benefits).toEqual(["Bonuslar"]);
    expect(content.extraContacts).toEqual([{ type: "phone", value: "+998901234567" }]);
    // A sentence with a number the notes never gave is dropped from the description.
    expect(content.description).toBe("Kiyim do‘koniga sotuvchi kerak. Maosh 4-5 mln.");
    expect(content.city).toBe("Tashkent");
  });

  it("an amount needs a digit in its words; words alone never become pay", () => {
    const { content } = checkDraft(draftOut({}, { salaryMax: { value: 8_000_000, source: "sotuvchi kerak" } }), NOTES);
    expect(content.salaryMax).toBeNull();
  });

  it("marks proposed lines as suggested and drops proposed lines with numbers", () => {
    const { content, assist } = checkDraft(
      draftOut({
        responsibilities: [
          { text: "Mijozlarga maslahat berish", source: null },
          { text: "Kassada ishlash", source: "sotuvchi kerak" },
        ],
        mustHaves: [
          { text: "Savdoda 3 yil tajriba", source: null },
          { text: "Kassa apparati bilan ishlay olish", source: null },
        ],
        niceToHaves: [{ text: "Rus tili", source: null }],
      }),
      NOTES,
    );
    expect(content.responsibilities).toEqual(["Mijozlarga maslahat berish", "Kassada ishlash"]);
    expect(content.mustHaves).toEqual(["Kassa apparati bilan ishlay olish"]);
    expect(content.requirements).toEqual(["Kassa apparati bilan ishlay olish", "Rus tili"]);
    expect(assist.suggested).toEqual([
      { field: "responsibilities", text: "Mijozlarga maslahat berish" },
      { field: "mustHaves", text: "Kassa apparati bilan ishlay olish" },
      { field: "niceToHaves", text: "Rus tili" },
    ]);
  });

  it("leaves exclusionary criteria out and says what it left out (uz, ru, en)", () => {
    for (const [notes, phrase] of [
      ["Kiyim do‘koniga sotuvchi kerak, faqat qizlar, 20-25 yosh. Maosh 4 mln.", "20-25 yosh"],
      ["Нужен продавец в магазин одежды, только девушки до 25 лет, славянской внешности.", "славянской внешности"],
      ["Shop assistant needed for a clothes store, women only, aged 20-25.", "women only"],
    ] as const) {
      const { content, assist } = checkDraft(
        draftOut({
          title: "Sotuvchi",
          description: `Kiyim do‘koniga sotuvchi kerak. ${phrase}.`,
          mustHaves: [{ text: `Sotuvchi, ${phrase}`, source: phrase }],
          leftOut: [phrase, "made up words"],
        }),
        notes,
      );
      expect(JSON.stringify(content), notes).not.toContain(phrase);
      expect(assist.leftOut.length, notes).toBeGreaterThan(0);
      expect(
        assist.leftOut.some(
          (l) => l.text.toLowerCase().includes(phrase.toLowerCase()) || phrase.toLowerCase().includes(l.text.toLowerCase()),
        ),
        notes,
      ).toBe(true);
      expect(assist.leftOut.every((l) => l.code === "exclusionary" && notes.includes(l.text))).toBe(true);
    }
  });

  it("reads facts from the photo text too, and keeps the notes when the model's text is empty", () => {
    const { content, transcript } = checkDraft(
      draftOut(
        { transcript: "ISHGA TAKLIF: Sotuvchi. Oylik 6 000 000 so'm", description: "" },
        { salaryMax: { value: 6_000_000, source: "Oylik 6 000 000 so'm" } },
      ),
      "Rasmdagi e'lon bo'yicha sotuvchi kerak",
    );
    expect(transcript).toContain("ISHGA TAKLIF");
    expect(content.salaryMax).toBe(6_000_000);
    expect(content.description).toBe("Rasmdagi e'lon bo'yicha sotuvchi kerak");
  });
});
