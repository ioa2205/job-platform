import { describe, expect, it } from "vitest";
import { createTranslator } from "@/i18n/catalog";
import type { PostingCounts, PostingRow } from "./postings";
import {
  countsLine,
  filterOf,
  isApartStep,
  isCurrentStep,
  orderVacancies,
  percentOf,
  pipeline,
  seriesPoints,
  startFilter,
} from "./vacancy-page";

const counts = (over: Partial<PostingCounts> = {}): PostingCounts => ({
  applicants: 0,
  new: 0,
  waiting: 0,
  byStage: {},
  suggestedTo: null,
  openedBy: 0,
  linkOpens: 0,
  answeredShare: null,
  medianAnswerDays: null,
  daysLeft: null,
  ...over,
});

const row = (id: string, over: Partial<PostingRow> = {}): PostingRow =>
  ({
    id,
    status: "published",
    reviewReason: null,
    updatedAt: "2026-11-10T10:00:00.000Z",
    content: { title: id },
    counts: counts(),
    ...over,
  }) as PostingRow;

describe("vacancy list", () => {
  it("puts each posting under one pill: paused is live, refused and taken down are drafts", () => {
    expect(filterOf(row("a", { status: "paused" }))).toBe("live");
    expect(filterOf(row("b", { status: "pending_review" }))).toBe("checking");
    expect(filterOf(row("c", { status: "rejected" }))).toBe("drafts");
    expect(filterOf(row("d", { status: "published", reviewReason: "taken_down" }))).toBe("drafts");
    expect(filterOf(row("e", { status: "closed" }))).toBe("closed");
  });

  it("opens on Live, or on the first pill that has anything", () => {
    expect(startFilter([row("a", { status: "draft" }), row("b")], undefined)).toBe("live");
    expect(startFilter([row("a", { status: "closed" }), row("b", { status: "draft" })], undefined)).toBe("drafts");
    expect(startFilter([row("a")], "closed")).toBe("closed");
    expect(startFilter([], undefined)).toBe("live");
  });

  it("orders waiting people first, then new people, then the most recently changed", () => {
    const ordered = orderVacancies([
      row("quiet-new", { updatedAt: "2026-11-12T00:00:00.000Z" }),
      row("new", { counts: counts({ new: 2 }), updatedAt: "2026-11-01T00:00:00.000Z" }),
      row("waiting", { counts: counts({ new: 1, waiting: 1 }), updatedAt: "2026-10-01T00:00:00.000Z" }),
      row("quiet-old", { updatedAt: "2026-11-02T00:00:00.000Z" }),
    ]);
    expect(ordered.map((r) => r.id)).toEqual(["waiting", "new", "quiet-new", "quiet-old"]);
  });

  it("writes the counts line with only the parts that say something", () => {
    const en = createTranslator("en");
    const live = row("a");
    expect(countsLine(live, counts({ applicants: 12, new: 4, waiting: 2, daysLeft: 9 }), en)).toBe(
      "12 applicants · 4 new · 2 waiting · 9 days left",
    );
    expect(countsLine(live, counts({ applicants: 1, daysLeft: 0 }), en)).toBe("1 applicant · Last day");
    expect(countsLine(live, counts({ daysLeft: 1 }), en)).toBe("No applicants yet · 1 day left");
    // Paused: days left say nothing while candidates can't see it.
    expect(countsLine(row("b", { status: "paused" }), counts({ applicants: 3, daysLeft: 5 }), en)).toBe("3 applicants");
    expect(countsLine(row("c", { status: "draft" }), counts(), en)).toBeNull();
    const ru = createTranslator("ru");
    expect(countsLine(live, counts({ applicants: 5, new: 2, daysLeft: 3 }), ru)).toBe("5 кандидатов · 2 новых · осталось 3 дня");
  });
});

describe("vacancy page", () => {
  it("builds the pipeline from the stages, with New as everyone not answered yet", () => {
    const steps = pipeline(counts({ byStage: { new: 2, viewed: 1, contacted: 4, rejected: 3, withdrawn: 1 } }));
    expect(steps.map((s) => [s.key, s.count])).toEqual([
      ["new", 3],
      ["shortlisted", 0],
      ["contacted", 4],
      ["interview", 0],
      ["offer", 0],
      ["hired", 0],
      ["rejected", 3],
    ]);
    expect(steps[0]!.state).toEqual({ stage: "new" });
    expect(steps[2]!.state).toEqual({ stage: "all", exact: "contacted" });
    expect(isCurrentStep(steps[0]!, { stage: "new", sort: "newest", page: 1 })).toBe(true);
    expect(isCurrentStep(steps[0]!, { stage: "all", sort: "newest", page: 1, exact: "new" })).toBe(false);
    expect(isCurrentStep(steps[2]!, { stage: "all", sort: "newest", page: 1, exact: "contacted" })).toBe(true);
    expect(isApartStep(steps[6]!)).toBe(true);
  });

  it("adds Vacancy closed only when someone was closed by the 14-day rule", () => {
    const steps = pipeline(counts({ byStage: { new: 1, closed: 2 } }));
    expect(steps.at(-1)).toEqual({ key: "closed", count: 2, state: { stage: "all", exact: "closed" } });
    expect(isApartStep(steps.at(-1)!)).toBe(true);
    expect(isApartStep(steps[1]!)).toBe(false);
  });

  it("turns the series into chart points without link opens, and shares into whole percentages", () => {
    const points = seriesPoints([{ day: "2026-11-18", opens: 3, linkOpens: 9, applied: 1 }], "en");
    expect(points).toEqual([{ label: expect.stringContaining("18"), rawDate: "2026-11-18", values: { opens: 3, applied: 1 } }]);
    expect(percentOf(0.666)).toBe(67);
    expect(percentOf(1)).toBe(100);
  });
});
