import { describe, expect, it } from "vitest";
import { createTranslator } from "@/i18n";
import { canClaim, claimNoteKey } from "./claims";

describe("claiming collected vacancies (EMPLOYER_ADMIN_PLAN.md M8)", () => {
  it("is offered only to a verified company that is not suspended", () => {
    expect(canClaim({ verification: "verified", suspended: false })).toBe(true);
    expect(canClaim({ verification: "verified", suspended: true })).toBe(false);
    for (const verification of ["unverified", "pending", "rejected"]) expect(canClaim({ verification, suspended: false })).toBe(false);
    expect(canClaim(null)).toBe(false);
  });

  it("says “in Telegram channels” only when every vacancy came from a channel", () => {
    expect(claimNoteKey([{ sources: ["telegram_channel"] }, { sources: ["telegram_channel"] }])).toBe("employer.claims.found");
    expect(claimNoteKey([{ sources: ["telegram_channel"] }, { sources: ["hh", "telegram_channel"] }])).toBe(
      "employer.claims.foundAnywhere",
    );
    expect(claimNoteKey([{ sources: [] }])).toBe("employer.claims.foundAnywhere");
  });

  it("counts in every language", () => {
    expect(createTranslator("en").t("employer.claims.found", { count: 3 })).toBe("I found 3 of your vacancies in Telegram channels");
    expect(createTranslator("ru").t("employer.claims.found", { count: 3 })).toBe("Я нашёл 3 ваши вакансии в Telegram-каналах");
    expect(createTranslator("ru").t("employer.claims.found", { count: 5 })).toBe("Я нашёл 5 ваших вакансий в Telegram-каналах");
    expect(createTranslator("uz-Latn").t("employer.claims.found", { count: 1 })).toBe(
      "Telegram kanallarida sizning 1 ta vakansiyangizni topdim",
    );
    expect(createTranslator("uz-Cyrl").t("employer.claims.claim")).toBe("Бириктириш");
  });
});
