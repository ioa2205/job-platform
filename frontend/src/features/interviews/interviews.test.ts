import { describe, expect, it } from "vitest";
import type { Interview } from "@/api/types";
import { featured, practisedCount, splitUpcomingPast, toStartsAt } from "./interviews";

const make = (id: string, startsAt: string, status: Interview["status"] = "scheduled") => ({ id, startsAt, status }) as Interview;
describe("interview helpers", () => {
  it("chooses the next scheduled interview and splits past items", () => {
    const items = [
      make("old", "2026-09-28T10:00:00Z"),
      make("later", "2026-10-02T10:00:00Z"),
      make("next", "2026-09-30T10:00:00Z"),
      make("cancel", "2026-09-30T09:00:00Z", "cancelled"),
    ];
    const now = Date.parse("2026-09-29T10:00:00Z");
    expect(featured(items, now)?.id).toBe("next");
    expect(splitUpcomingPast(items, now).upcoming.map((x) => x.id)).toEqual(["next", "later"]);
    expect(splitUpcomingPast(items, now).past.map((x) => x.id)).toEqual(["cancel", "old"]);
  });
  it("counts distinct practised questions and converts local date and time", () => {
    expect(practisedCount({ questions: [{ practice: [{}] }, { practice: [] }] } as unknown as NonNullable<Interview["prep"]>)).toBe(1);
    expect(toStartsAt("2026-10-01", "14:00")).toBe(new Date(2026, 9, 1, 14).toISOString());
  });
});
