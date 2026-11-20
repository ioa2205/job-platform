import { describe, expect, it } from "vitest";
import type { NotificationItem } from "@/api/types";
import { notificationTarget, notificationText } from "@/features/notifications/notifications";
import { createTranslator, locales } from "@/i18n";
import { change, greetingLine, headline, lineText, REPORT_ROWS, reportRange, reportWeekParam, suggestionLine, WEEK_NUMBERS } from "./day";

const i18n = createTranslator("en");
const item = (kind: string, data: Record<string, unknown>): NotificationItem => ({
  id: kind,
  kind,
  data,
  deliveredVia: [],
  readAt: null,
  createdAt: "2026-11-23T05:00:00.000Z",
});
const setup = (firstVacancy: boolean) => ({ verification: "verified" as const, verificationAsked: false, firstVacancy });

describe("the Overview's opening (H8)", () => {
  it("says the line the server chose, and the setup sentence for a company that never published", () => {
    expect(lineText(i18n, headline({ line: { code: "new_applicants", count: 2 }, setup: setup(false) }))).toBe("2 new applicants.");
    expect(lineText(i18n, headline({ line: { code: "best_waiting", count: 1 }, setup: setup(false) }))).toBe(
      "1 applicant shows every must-have and is waiting.",
    );
    expect(lineText(i18n, headline({ line: { code: "all_clear", count: 0 }, setup: setup(false) }))).toBe("Nothing needs you right now.");
    expect(headline({ line: { code: "all_clear", count: 0 }, setup: setup(true) }).code).toBe("setup");
    // Something that needs doing still leads, even before the first vacancy (a draft, say).
    expect(headline({ line: { code: "drafts", count: 1 }, setup: setup(true) })).toEqual({ code: "drafts", count: 1 });
  });

  it("has every line and note in every language", () => {
    const codes = ["best_waiting", "interviews_today", "offers_answered", "new_applicants", "closing_soon", "drafts", "feedback"] as const;
    for (const locale of locales) {
      const tr = createTranslator(locale);
      for (const code of codes) {
        expect(lineText(tr, { code, count: 3 })).toContain("3");
        expect(tr.t(`employer.day.note.${code}`)).not.toBe("");
      }
      expect(greetingLine(tr, new Date("2026-11-20T07:00:00"))).toContain("20");
    }
  });

  it("greets by the time of day with the date", () => {
    expect(greetingLine(i18n, new Date("2026-11-20T08:00:00"))).toBe("Good morning · Friday, November 20");
    expect(greetingLine(i18n, new Date("2026-11-20T19:00:00"))).toMatch(/^Good evening · /);
  });

  it("shows at most four numbers in a row", () => {
    expect(WEEK_NUMBERS).toHaveLength(4);
    for (const row of REPORT_ROWS) expect(row.length).toBeLessThanOrEqual(4);
    expect(change(3, 1)).toBe("up");
    expect(change(1, 3)).toBe("down");
    expect(change(2, 2)).toBe("same");
    expect(change(null, 2)).toBeNull();
  });
});

describe("the weekly report (H8)", () => {
  it("reads the week from the URL, latest by default", () => {
    expect(reportWeekParam("2026-11-16")).toBe("2026-11-16");
    expect(reportWeekParam("latest")).toBe("latest");
    expect(reportWeekParam("../admin")).toBe("latest");
    expect(reportWeekParam(undefined)).toBe("latest");
  });

  it("names the Monday-to-Sunday range and the suggestions", () => {
    expect(reportRange(i18n, "2026-11-16")).toBe("Mon, Nov 16 – Sun, Nov 22");
    expect(reportRange(i18n, "2026-12-28")).toBe("Mon, Dec 28 – Sun, Jan 3");
    expect(suggestionLine(i18n, { code: "no_applicants", postingId: "p", title: "Cook", days: null })).toMatch(/^“Cook”: no one applied/);
    expect(suggestionLine(i18n, { code: "pay_below_market", postingId: "p", title: null, days: null })).toMatch(/^“Untitled vacancy”/);
    expect(suggestionLine(i18n, { code: "slow_answers", postingId: null, title: null, days: 5 })).toContain("5 days");
    expect(suggestionLine(i18n, { code: "slow_answers", postingId: null, title: null, days: null })).toContain("more than 3 days");
  });

  it("is in the inbox with no numbers or names, and opens its week", () => {
    const weekly = item("employer_weekly_report", { companyId: "c", companyName: "Oila Market", week: "2026-11-16", applied: 4 });
    expect(notificationText(weekly, i18n)).toBe("Your weekly report for Oila Market is ready.");
    expect(notificationTarget(weekly)).toBe("/employer/reports/2026-11-16");
    expect(notificationTarget(item("employer_weekly_report", { companyName: "X" }))).toBe("/employer/reports/latest");
  });
});
