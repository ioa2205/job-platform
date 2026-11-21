import { describe, expect, it } from "vitest";
import { createTranslator } from "@/i18n";
import type { CompanySignal } from "./queries";
import { signalDetail } from "./signals";

const signal = (over: Partial<CompanySignal>): CompanySignal => ({
  id: "s1",
  code: "ghosting",
  company: { id: "c1", name: "Oila Market", suspended: false },
  posting: null,
  data: {},
  firstSeenAt: "2026-11-20T01:00:00.000Z",
  lastSeenAt: "2026-11-21T01:00:00.000Z",
  dismissedAt: null,
  dismissedByName: null,
  dismissNote: null,
  ...over,
});

const pct = (v: number) => `${Math.round(v * 100)}%`;

describe("signals (H13)", () => {
  it("puts each signal's numbers into a sentence with a label for each", () => {
    const { t } = createTranslator("en");
    expect(signalDetail(signal({ code: "harvesting", data: { downloads: 29, exports: 1, answerRate: 0.1 } }), t, pct)).toBe(
      "CV downloads in 7 days: 29 · exports: 1 · of those applicants answered: 10%",
    );
    expect(signalDetail(signal({ data: { waiting: 24 } }), t, pct)).toBe("People waiting more than 7 days: 24");
    expect(signalDetail(signal({ code: "risky_edit", posting: { id: "p1", title: "Kassir" }, data: { edits: 2 } }), t, pct)).toBe(
      "“Kassir” · edits sent to review by risk flags in 7 days: 2",
    );
    expect(signalDetail(signal({ code: "review_mistakes", data: { reviews: 30, reported: 4 } }), t, pct)).toBe(
      "Reported mistakes: 4 of 30 reviews in 30 days",
    );
  });

  it("names every signal in every language", () => {
    const codes = ["harvesting", "ghosting", "risky_edit", "exclusionary_published", "review_mistakes"] as const;
    for (const locale of ["en", "ru", "uz-Latn", "uz-Cyrl"] as const) {
      const { t } = createTranslator(locale);
      for (const code of codes) {
        const name = t(`admin.sig_${code}`);
        expect(name, `${locale} ${code}`).not.toContain("admin.");
        expect(signalDetail(signal({ code, posting: { id: "p1", title: "Kassir" }, data: { waiting: 3 } }), t, pct)).not.toMatch(/[{}]/);
      }
    }
  });
});
