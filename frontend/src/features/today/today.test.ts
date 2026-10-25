import { describe, expect, it } from "vitest";
import type { TodayView } from "@/api/types";
import { headlineState, stackItems } from "./today";
const vacancy = (id: string) => ({
  id,
  title: "Designer",
  company: "Company",
  city: null,
  workFormat: null,
  salaryMin: null,
  salaryMax: null,
  salaryCurrency: null,
  salaryPeriod: null,
});
const prepared = (id: string): TodayView["prepared"][number] => ({
  vacancy: vacancy(id),
  applicationId: `app-${id}`,
  channel: "email",
  language: "en",
  answers: 0,
  score: 90,
  assessment: null,
  reasons: [],
});
const match = (id: string): TodayView["topMatches"][number] => ({
  vacancy: vacancy(id),
  matchId: `match-${id}`,
  score: 80,
  assessment: null,
  level: "strong",
  reasons: [],
});
describe("today", () => {
  it("chooses prepared, then matches, then nothing", () => {
    expect(headlineState({ prepared: [], topMatches: [] })).toBe("nothing");
    expect(headlineState({ prepared: [], topMatches: [match("a")] })).toBe("matches");
    expect(headlineState({ prepared: [prepared("a")], topMatches: [match("b")] })).toBe("prepared");
  });
  it("puts prepared items first, deduplicates vacancies and keeps at most three", () => {
    const items = stackItems({ prepared: [prepared("a")], topMatches: [match("a"), match("b"), match("c"), match("d")] });
    expect(items.map((i) => [i.kind, i.vacancy.id])).toEqual([
      ["prepared", "a"],
      ["match", "b"],
      ["match", "c"],
    ]);
    expect(stackItems({ prepared: [], topMatches: [] })).toEqual([]);
    expect(stackItems({ prepared: [prepared("b"), prepared("a")], topMatches: [match("c")] }).map((i) => i.vacancy.id)).toEqual([
      "b",
      "a",
      "c",
    ]);
  });
});
