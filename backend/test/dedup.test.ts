import { describe, expect, it } from "vitest";
import { fingerprintOf, isSameJob } from "../src/modules/vacancies/pipeline.js";

const job = (title: string, company: string | null, contact?: string) => ({
  title,
  company,
  applyMethods: contact ? [{ type: "telegram" as const, value: contact }] : [],
});

describe("duplicate detection", () => {
  it("merges the same job posted in different channels and scripts", () => {
    expect(isSameJob(job("Бухгалтер", "Anor Bank"), job("Buxgalter", "Anor bank"))).toBe(true);
    expect(isSameJob(job("Operator call-markaz", null, "hr_x"), job("Call-markaz operatori", null, "hr_x"))).toBe(true);
  });

  it("keeps different roles from the same employer apart", () => {
    expect(isSameJob(job("Buxgalter", "Anor Bank", "anor_hr"), job("Bosh buxgalter", "Anor Bank", "anor_hr"))).toBe(false);
    expect(isSameJob(job("Sotuvchi", "Makro", "makro_hr"), job("Sotuvchi-konsultant", "Makro", "makro_hr"))).toBe(false);
  });

  it("keeps the same role in different cities apart", () => {
    const tashkent = { ...job("Менеджер смены", "Dodo Pizza"), city: "Tashkent" };
    expect(isSameJob(tashkent, { ...job("Менеджер смены", "Dodo Pizza"), city: "Bukhara" })).toBe(false);
    expect(isSameJob(tashkent, { ...job("Менеджер смены", "Dodo Pizza"), city: null })).toBe(true);
    const base = { applyMethods: [], salaryMin: null, title: "Менеджер смены", company: "Dodo Pizza" };
    expect(fingerprintOf({ ...base, city: "Tashkent" })).not.toBe(fingerprintOf({ ...base, city: "Bukhara" }));
  });

  it("needs a shared employer or contact", () => {
    expect(isSameJob(job("Haydovchi", "Yandex"), job("Haydovchi", "Uzum"))).toBe(false);
    expect(isSameJob(job("Haydovchi", null), job("Haydovchi", null))).toBe(false);
  });

  it("gives the same fingerprint regardless of script and case", () => {
    const base = { applyMethods: [{ type: "telegram" as const, value: "Anor_HR" }], city: null, salaryMin: null };
    expect(fingerprintOf({ ...base, title: "Бухгалтер", company: "Anor Bank" })).toBe(
      fingerprintOf({ ...base, title: "buxgalter", company: "anor bank" }),
    );
  });
});
