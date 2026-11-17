/**
 * `vacancyValues` (EMPLOYER_ADMIN_PLAN.md M3 step 2) must produce exactly the columns `upsertVacancy` built inline
 * before the refactor. The reference below is that inline code, unchanged. No database is used.
 */
import { describe, expect, it } from "vitest";
import { config } from "../src/config.js";
import { toMonthlyUzs } from "../src/lib/salary.js";
import { checkVacancyFlags } from "../src/lib/scam.js";
import { canonicalRole } from "../src/lib/roles.js";
import { canonicalSkill } from "../src/lib/skills.js";
import { normalize } from "../src/lib/text.js";
import { deterministicExtract, heuristicExtract, type ExtractedVacancy } from "../src/modules/vacancies/extract.js";
import { fingerprintOf, searchTextOf, vacancyValues, type VacancyContext } from "../src/modules/vacancies/pipeline.js";
import { EMAIL_VACANCY } from "./fixtures.js";

function previousValues(v: ExtractedVacancy, ctx: VacancyContext, now: Date) {
  const fingerprint = fingerprintOf(v);
  const searchText = searchTextOf(v);
  const market = ctx.market ?? "uz";
  const monthlyMax = toMonthlyUzs(v.salaryMax ?? v.salaryMin, v.salaryCurrency, v.salaryPeriod, config.USD_UZS_RATE);
  const { flags, score } = checkVacancyFlags({
    text: ctx.rawText,
    company: v.company,
    monthlyUzsMax: monthlyMax,
    experienceYearsMin: v.experienceYearsMin,
    usdUzsRate: config.USD_UZS_RATE,
    aiRedFlags: v.redFlags,
  });
  if (v.salaryMin === null && v.salaryMax === null && !v.salaryNegotiable) flags.push({ code: "salary_not_stated", severity: "info" });
  const base = ctx.postedAt ?? now;
  const expiresAt = v.deadline ?? new Date(base.getTime() + 30 * 86_400_000);
  return {
    market,
    ownerUserId: ctx.ownerUserId ?? null,
    title: v.title,
    company: v.company,
    salaryMin: v.salaryMin,
    salaryMax: v.salaryMax,
    salaryCurrency: v.salaryCurrency,
    salaryPeriod: v.salaryPeriod,
    salaryGross: v.salaryGross,
    salaryNegotiable: v.salaryNegotiable,
    salaryText: v.salaryText,
    city: v.city,
    locationText: v.locationText,
    workFormat: v.workFormat,
    schedule: v.schedule,
    experienceYearsMin: v.experienceYearsMin,
    requirements: v.requirements,
    responsibilities: v.responsibilities,
    benefits: v.benefits,
    skills: v.skills,
    languagesRequired: v.languagesRequired,
    applyMethods: v.applyMethods,
    deadline: v.deadline,
    postLanguage: v.postLanguage,
    description: ctx.rawText.slice(0, 8000),
    flags,
    scamScore: score,
    fingerprint,
    searchText,
    discoveryText: normalize(
      [
        canonicalRole(v.title),
        v.title,
        v.company,
        v.city,
        ...v.skills.map(canonicalSkill),
        ...v.requirements,
        ...v.responsibilities,
        ctx.rawText,
      ].join(" "),
    ),
    extractedBy: ctx.extractedBy,
    firstSeenAt: base,
    lastSeenAt: now,
    lastCheckedAt: now,
    expiresAt,
    status: expiresAt.getTime() < now.getTime() ? "expired" : "active",
  };
}

const POSTS = [
  EMAIL_VACANCY,
  ["Vakansiya: Sotuvchi", "Maosh: kelishilgan", "Manzil: Samarqand", "Murojaat uchun: @oila_hr"].join("\n"),
  ["Требуется бухгалтер", "Зарплата: от 800$", "Опыт: 3 года", "Удалённо", "Резюме: hr@example.uz", "Предоплата за обучение"].join("\n"),
  "Ishga oldindan to‘lov qilish kerak. Karta raqamingizni yuboring. Oylik 5000$ tajribasiz. +998 90 123 45 67",
];

describe("vacancyValues", () => {
  it("equals the values upsertVacancy computed before the refactor", () => {
    const now = new Date("2026-11-17T10:00:00Z");
    let compared = 0;
    for (const text of POSTS) {
      const input = { text, images: [], url: null };
      const result = deterministicExtract(input) ?? heuristicExtract(input);
      for (const v of result.vacancies) {
        for (const ctx of [
          { postedAt: null, rawText: text, extractedBy: result.extractedBy },
          { postedAt: new Date("2026-09-01T00:00:00Z"), rawText: text, extractedBy: "rules", market: "kz" as const, ownerUserId: "u1" },
        ]) {
          expect(vacancyValues(v, ctx, now)).toEqual(previousValues(v, ctx, now));
          compared++;
        }
      }
    }
    expect(compared).toBeGreaterThanOrEqual(6);
  });
});
