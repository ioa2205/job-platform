import { describe, expect, it } from "vitest";
import type { Fact } from "@/api/types";
import { profileSummary, reviewAction, sourceLabel } from "./profile";

const fact = (kind: Fact["kind"], text: string, data: Record<string, unknown> = {}, status: Fact["status"] = "confirmed") =>
  ({ kind, text, data, status, source: "candidate", createdAt: "2026-09-29T00:00:00Z" }) as Fact;
describe("profile helpers", () => {
  it("summarizes only confirmed facts", () => {
    expect(
      profileSummary(
        [
          fact("headline", "Designer"),
          fact("summary", "", { totalYears: 4 }),
          fact("location", "Tashkent", { city: "Tashkent" }),
          fact("headline", "Ignore", {}, "suggested"),
        ],
        (n) => `${n} years`,
      ),
    ).toBe("Designer · 4 years · Tashkent");
  });
  it("identifies provenance and review actions", () => {
    expect(sourceLabel(fact("skill", "Figma"))).toEqual({ source: "candidate", at: "2026-09-29T00:00:00Z" });
    expect(reviewAction({ code: "experience_dates_missing", severity: "important", factId: "a" })).toBe("edit");
    expect(reviewAction({ code: "add_summary", severity: "suggestion" })).toBe("add");
    expect(reviewAction({ code: "confirm_suggested_facts", severity: "important" })).toBe("confirm");
  });
});
