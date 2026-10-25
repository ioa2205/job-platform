import { describe, expect, it } from "vitest";
import { locales } from "@/i18n/locales";
import { formatDate } from "./date-format";
import { formatDay } from "./dates";
import { periodDisplay } from "@/features/applications/cv";

describe("calendar labels", () => {
  it.each(locales)("formats every month in %s without generic ICU month codes", (locale) => {
    for (let month = 0; month < 12; month++) {
      const date = new Date(Date.UTC(2026, month, 25, 12));
      for (const options of [
        { weekday: "long", month: "long", day: "numeric" },
        { dateStyle: "medium", timeStyle: "short" },
        { month: "2-digit", day: "2-digit", year: "numeric" },
      ] as const)
        expect(formatDate(date, locale, { ...options, timeZone: "UTC" })).not.toMatch(/\bM\d{1,2}\b/);
      expect(formatDay(date.toISOString(), locale)).not.toMatch(/\bM\d{1,2}\b/);
    }
    expect(periodDisplay("2026-10 – 2026-12", locale)).not.toMatch(/\bM\d{1,2}\b/);
  });
  it("uses the chosen Uzbek script and the requested timezone across midnight", () => {
    const iso = "2026-10-24T23:30:00Z";
    expect(formatDate(iso, "uz-Latn", { weekday: "long", day: "numeric", month: "long", timeZone: "Asia/Tashkent" })).toMatch(
      /yakshanba.*25 oktabr/,
    );
    expect(formatDate(iso, "uz-Cyrl", { weekday: "long", day: "numeric", month: "long", timeZone: "Asia/Tashkent" })).toMatch(
      /якшанба.*25 октябр/,
    );
    expect(periodDisplay("2026-10", "uz-Latn")).toBe("oktabr 2026");
    expect(periodDisplay("2026-10", "uz-Cyrl")).toBe("октябр 2026");
  });
});
