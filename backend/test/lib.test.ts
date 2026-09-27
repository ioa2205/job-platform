import { describe, expect, it } from "vitest";
import {
  anonymizeContacts,
  detectLanguage,
  extractContacts,
  normalize,
  normalizePhone,
  redactPersonalData,
  tokens,
  trigramSimilarity,
} from "../src/lib/text.js";
import { parseSalary, parseSalaryLine, toMonthlyUzs } from "../src/lib/salary.js";
import { checkVacancyFlags } from "../src/lib/scam.js";
import { hashPassword, verifyPassword } from "../src/lib/crypto.js";

describe("text", () => {
  it("normalizes Cyrillic, Latin and apostrophes to one form", () => {
    expect(normalize("Бухгалтер")).toBe("buxgalter");
    expect(normalize("Buxgalter!")).toBe("buxgalter");
    expect(normalize("Oʻzbekiston")).toBe(normalize("O'zbekiston"));
    expect(normalize("Қарши")).toBe("qarshi");
    expect(normalize("C# / .NET developer")).toBe("c# .net developer");
  });

  it("drops stop words from tokens", () => {
    expect(tokens("Sotuvchi kerak va kassir")).toEqual(["sotuvchi", "kassir"]);
  });

  it("detects post language", () => {
    expect(detectLanguage("Xodim kerak! Talablar: tajriba 1 yil, maosh kelishilgan holda")).toBe("uz_latn");
    expect(detectLanguage("Требуется бухгалтер. Опыт работы от 2 лет, зарплата по итогам собеседования")).toBe("ru");
    expect(detectLanguage("Ҳисобчи керак. Тажриба: 2 йил, маош ўзаро келишилган ҳолда, қўшимча имтиёзлар")).toBe("uz_cyrl");
    expect(detectLanguage("We are hiring a Python developer with 3 years of experience")).toBe("en");
  });

  it("extracts contacts", () => {
    const c = extractContacts(
      "Rezyume: hr@company.uz yoki @hr_manager ga. Tel: +998 90 123-45-67, (93) 555 11 22. https://forms.gle/abc123 t.me/joinchat/xyz",
    );
    expect(c.emails).toEqual(["hr@company.uz"]);
    expect(c.telegram).toEqual(["hr_manager"]);
    expect(c.phones).toEqual(["+998901234567", "+998935551122"]);
    expect(c.urls).toEqual(["https://forms.gle/abc123"]);
  });

  it("anonymizes contacts consistently and keeps channel handles", () => {
    const out = anonymizeContacts(
      "Rezyume: @real_hr, real.hr@corp.uz, +998 93 555 11 22. Yana: t.me/real_hr, (93) 555-11-22. Kanal: @toshkent_ish",
      new Set(["toshkent_ish"]),
    );
    expect(out).not.toMatch(/real|corp\.uz|555/);
    expect(out).toContain("@toshkent_ish");
    const c = extractContacts(out);
    expect(c.phones).toHaveLength(1);
    expect(c.emails).toEqual(["contact1@example.com"]);
    expect(c.telegram.sort()).toEqual(["contact_03", "toshkent_ish"]);
  });

  it("does not read IDs inside links or invalid codes as phone numbers", () => {
    const c = extractContacts("Повар (https://hh.uz/api/click?vacancyId=133257515&x=1) hh.uz/vacancy/132388034 tel: 13 325 75 15");
    expect(c.phones).toEqual([]);
    expect(normalizePhone("+998 33 325 75 15")).toBe("+998333257515");
    expect(normalizePhone("998131234567")).toBeNull();
  });

  it("redacts personal data", () => {
    const out = redactPersonalData("Ali Valiyev, ali@mail.uz, +998 90 123 45 67, passport AA1234567");
    expect(out).not.toContain("ali@mail.uz");
    expect(out).not.toContain("123 45 67");
    expect(out).not.toContain("AA1234567");
    expect(out).toContain("Ali Valiyev");
  });

  it("scores trigram similarity", () => {
    expect(trigramSimilarity("Python developer", "Python dasturchi")).toBeGreaterThan(0.3);
    expect(trigramSimilarity("Бухгалтер", "buxgalter")).toBe(1);
    expect(trigramSimilarity("Driver", "Accountant")).toBeLessThan(0.1);
  });
});

describe("salary", () => {
  it.each([
    ["Maosh: 5-7 mln so'm", { min: 5_000_000, max: 7_000_000, currency: "UZS", period: "month" }],
    ["Зарплата от 3 000 000 сум", { min: 3_000_000, max: null, currency: "UZS" }],
    ["Oylik: 4 000 000 so'mdan 6 000 000 so'mgacha", { min: 4_000_000, max: 6_000_000, currency: "UZS" }],
    ["З/п: до 10 млн", { min: null, max: 10_000_000, currency: "UZS" }],
    ["Salary: $800 – $1200", { min: 800, max: 1200, currency: "USD" }],
    ["💰 Narxi: 100$+ boshlab", { min: 100, max: null, currency: "USD" }],
    ["Ish haqi: kuniga 200 000 so'm", { min: 200_000, max: 200_000, currency: "UZS", period: "day" }],
    ["Зарплата: 2000$ в месяц", { min: 2000, max: 2000, currency: "USD" }],
    ["Maosh: 5.5 mln", { min: 5_500_000, max: 5_500_000, currency: "UZS" }],
  ])("parses %s", (line, expected) => {
    expect(parseSalaryLine(line)).toMatchObject(expected);
  });

  it("recognizes negotiable pay", () => {
    expect(parseSalary("Oylik: kelishilgan holda")).toMatchObject({ negotiable: true, min: null });
    expect(parseSalary("Зарплата: по итогам собеседования")).toMatchObject({ negotiable: true });
  });

  it("finds the salary line inside a post and ignores phone numbers", () => {
    const post = "Sotuvchi kerak\nTalablar: 1 yil tajriba\nMaosh: 4 mln so'm, tel 90 123 45 67\nManzil: Chilonzor";
    expect(parseSalary(post)).toMatchObject({ min: 4_000_000, max: 4_000_000, currency: "UZS" });
  });

  it("returns nothing when no salary is mentioned", () => {
    expect(parseSalary("Python dasturchi kerak. Tajriba 2 yil.")).toMatchObject({ min: null, max: null, negotiable: false });
  });

  it("converts to monthly so'm", () => {
    expect(toMonthlyUzs(1000, "USD", "month", 12600)).toBe(12_600_000);
    expect(toMonthlyUzs(200_000, "UZS", "day", 12600)).toBe(4_400_000);
    expect(toMonthlyUzs(1000, "USD", "project", 12600)).toBeNull();
    expect(toMonthlyUzs(null, "USD", "month", 12600)).toBeNull();
  });
});

describe("scam flags", () => {
  const base = { company: "Artel", monthlyUzsMax: 6_000_000, experienceYearsMin: 1, usdUzsRate: 12600 };

  it("flags payment requests in Russian and Uzbek", () => {
    expect(checkVacancyFlags({ ...base, text: "Работа! Нужна предоплата за оформление документов" }).flags).toContainEqual({
      code: "payment_request",
      severity: "danger",
    });
    expect(checkVacancyFlags({ ...base, text: "Ishga kirish uchun oldindan to'lov qilish kerak" }).score).toBeGreaterThanOrEqual(50);
  });

  it("flags unlicensed work abroad but not licensed agencies", () => {
    const unlicensed = checkVacancyFlags({ ...base, text: "Koreyaga ishga yuboramiz, tez va oson" });
    expect(unlicensed.flags).toContainEqual({ code: "work_abroad", severity: "warning" });
    const licensed = checkVacancyFlags({ ...base, text: "Koreyaga ishga. Litsenziya №123 berilgan agentlik" });
    expect(licensed.flags).toContainEqual({ code: "work_abroad", severity: "info" });
  });

  it("flags unrealistic pay without experience", () => {
    const r = checkVacancyFlags({ ...base, text: "Operator kerak", monthlyUzsMax: 80_000_000, experienceYearsMin: 0 });
    expect(r.flags.map((f) => f.code)).toContain("unrealistic_pay");
  });

  it("leaves a normal vacancy clean", () => {
    const r = checkVacancyFlags({ ...base, text: "Buxgalter kerak. Tajriba 2 yil. 1C bilishi shart. Maosh 6 mln so'm." });
    expect(r.flags).toEqual([]);
    expect(r.score).toBe(0);
  });

  // Phrases from real hh.uz vacancies (28 Sep 2026) that an earlier version wrongly hid as scams.
  it.each([
    "Условия: фиксированная ставка + бонусная часть за KPI",
    "Полная ставка, зарплата вовремя",
    "Oylik 3 mln so'mdan stavka + sotuvdan bonus",
    "Moliya bozori, foiz stavkalari va makroiqtisodiy ko'rsatkichlar",
    "Расчёт и перечисление страховых взносов во внебюджетные фонды",
    "Контроль таможенного оформления и закрытия импортных предоплат",
    "Бесплатное обучение курьера, ежедневные выплаты",
    "Проводит регулярные 1-on-1 и p2p сессии, даёт обратную связь",
  ])("does not hide a normal vacancy: %s", (text) => {
    expect(checkVacancyFlags({ ...base, text }).score).toBeLessThan(50);
  });

  it.each([
    "Нужна предоплата 200 000 сум за форму",
    "Вступительный взнос 100$, потом работа",
    "Платное обучение, после него трудоустройство",
    "Ставки на спорт, работа из дома",
    "Kripto arbitraj orqali kuniga 100$",
    "P2P арбитраж, доход от 500$ в неделю",
  ])("hides a scam: %s", (text) => {
    expect(checkVacancyFlags({ ...base, text }).score).toBeGreaterThanOrEqual(50);
  });

  it("warns about crypto and forex without hiding", () => {
    const r = checkVacancyFlags({ ...base, text: "Менеджер по продажам: понимание рынка Forex и платформ MetaTrader" });
    expect(r.flags).toContainEqual({ code: "crypto_or_forex", severity: "warning" });
    expect(r.score).toBeLessThan(50);
  });
});

describe("passwords", () => {
  it("hashes and verifies", async () => {
    const hash = await hashPassword("correct horse battery");
    expect(await verifyPassword("correct horse battery", hash)).toBe(true);
    expect(await verifyPassword("wrong", hash)).toBe(false);
  });
});
