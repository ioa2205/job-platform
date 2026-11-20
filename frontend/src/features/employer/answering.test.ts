import { describe, expect, it } from "vitest";
import { createTranslator } from "@/i18n";
import { employerStatusLine } from "@/features/applications/status";
import { BOARD_COLUMNS, columnCount, columnState, outcomeText, readView, reviewKey } from "./answering";
import { bulkOutcome, isFinal, notOpened, parseOnly, REJECTION_REASONS, reviewOrder, stageActions } from "./submissions";

const en = createTranslator("en");
const key = (k: string, mods: Partial<Record<"ctrlKey" | "metaKey" | "altKey", boolean>> & { code?: string } = {}) =>
  reviewKey({ key: k, code: "", ctrlKey: false, metaKey: false, altKey: false, ...mods });
const id = (n: number) => `0b5c8d0e-0000-4000-8000-${String(n).padStart(12, "0")}`;

describe("answering many at once (H4)", () => {
  it("counts done, skipped as final and failed apart, and says so in one line", () => {
    const results = [
      { id: "a", ok: true },
      { id: "b", ok: true },
      { id: "c", ok: false, code: "final" },
      { id: "d", ok: false, code: "not_found" },
    ];
    expect(bulkOutcome(results)).toEqual({ done: 2, final: 1, failed: 1 });
    expect(outcomeText(results, en.t)).toBe(
      "2 applicants updated. 1 skipped: the outcome was already final. 1 couldn’t be changed. Reload and try again.",
    );
    expect(outcomeText([{ id: "a", ok: true }], en.t)).toBe("1 applicant updated.");
  });

  it("counts only people nobody has opened as not opened yet", () => {
    const rows = [
      { id: "1", stage: "new" as const, postingId: "p" },
      { id: "2", stage: "viewed" as const, postingId: "p" },
      { id: "3", stage: "new" as const, postingId: "p" },
      { id: "4", stage: "shortlisted" as const, postingId: "p" },
    ];
    expect(notOpened(rows).map((r) => r.id)).toEqual(["1", "3"]);
    expect(en.t("employer.answering.bulkReject.unopened", { count: 2 })).toBe(
      "2 of them haven’t been opened yet. The checklist can miss things.",
    );
  });

  it("treats closed as final, and offers unreachable but never vacancy_closed by hand", () => {
    expect(isFinal("closed")).toBe(true);
    expect(stageActions("closed")).toEqual([]);
    expect(REJECTION_REASONS).toContain("unreachable");
    expect(REJECTION_REASONS).not.toContain("vacancy_closed" as never);
  });
});

describe("review mode (H4)", () => {
  it("keeps the queue's order, limited to the people asked for", () => {
    const queue = ["c", "a", "b"];
    expect(reviewOrder(queue, undefined)).toEqual(["c", "a", "b"]);
    expect(reviewOrder(queue, ["b", "c", "gone"])).toEqual(["c", "b"]);
  });

  it("reads only well-formed ids from the URL, at most 100", () => {
    expect(parseOnly(undefined)).toBeUndefined();
    expect(parseOnly("nope,also-no")).toBeUndefined();
    expect(parseOnly(`${id(1)},bad,${id(2)}`)).toEqual([id(1), id(2)]);
    expect(parseOnly(Array.from({ length: 120 }, (_, n) => id(n)).join(","))).toHaveLength(100);
  });

  it("maps S, N, L and Enter, and leaves keys with modifiers alone", () => {
    expect(key("s")).toBe("shortlist");
    expect(key("N")).toBe("notFit");
    expect(key("l")).toBe("later");
    expect(key("Enter")).toBe("open");
    expect(key("x")).toBeNull();
    expect(key("s", { ctrlKey: true })).toBeNull();
    expect(key("l", { metaKey: true })).toBeNull();
    // A Cyrillic layout: the letter typed is "ы", the physical key is S.
    expect(key("ы", { code: "KeyS" })).toBe("shortlist");
    expect(key("д", { code: "KeyL" })).toBe("later");
    expect(key("ф", { code: "KeyA" })).toBeNull();
  });
});

describe("the board (H4)", () => {
  it("has New to Hired, with New holding new and viewed", () => {
    expect(BOARD_COLUMNS).toEqual(["new", "shortlisted", "contacted", "interview", "offer", "hired"]);
    const counts = { byStage: { new: 2, viewed: 3, offer: 1 } };
    expect(columnCount("new", counts)).toBe(5);
    expect(columnCount("offer", counts)).toBe(1);
    expect(columnCount("hired", counts)).toBe(0);
    expect(columnState("new")).toEqual({ stage: "new", page: 1 });
    expect(columnState("interview")).toEqual({ stage: "all", exact: "interview", page: 1 });
  });

  it("remembers only a known view", () => {
    expect(readView("board")).toBe("board");
    expect(readView(null)).toBe("list");
    expect(readView("grid")).toBe("list");
  });
});

describe("the candidate side of closing (H4)", () => {
  it("names the company that closed the vacancy, or the employer when none is named", () => {
    expect(employerStatusLine({ stage: "closed", reason: null } as never, en, "Akfa")).toBe("Akfa closed this vacancy");
    expect(employerStatusLine({ stage: "closed", reason: null } as never, en, null)).toBe("The employer closed this vacancy");
  });

  it("shows the new reasons like the other employer reasons, in every language", () => {
    expect(employerStatusLine({ stage: "rejected", reason: "unreachable" } as never, en)).toBe("Not selected — they couldn’t reach you");
    for (const locale of ["ru", "uz-Latn", "uz-Cyrl"] as const) {
      const tr = createTranslator(locale);
      const line = employerStatusLine({ stage: "rejected", reason: "vacancy_closed" } as never, tr);
      expect(line).toBeTruthy();
      expect(line).not.toContain("{reason}");
      expect(employerStatusLine({ stage: "closed", reason: null } as never, tr, "Akfa")).toContain("Akfa");
    }
  });
});
