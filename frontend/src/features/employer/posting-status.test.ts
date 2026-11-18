import { describe, expect, it } from "vitest";
import { createTranslator } from "@/i18n";
import { shownStatus, statusLine } from "./posting-status";
import type { Posting } from "./postings";

const i18n = createTranslator("en");
const posting = (over: Partial<Posting>): Posting =>
  ({
    id: "p",
    companyId: "c",
    status: "published",
    origin: "direct",
    content: { title: "Cashier" },
    vacancyId: "v",
    reviewReason: null,
    closedReason: null,
    publishedAt: "2026-11-01T08:00:00.000Z",
    expiresAt: "2026-12-01T08:00:00.000Z",
    lastConfirmedAt: null,
    createdAt: "2026-11-01T08:00:00.000Z",
    updatedAt: "2026-11-01T08:00:00.000Z",
    checks: [],
    missing: [],
    canExtend: true,
    ...over,
  }) as Posting;

describe("posting status", () => {
  it("shows a posting a moderator took down as not published, with the reason in plain words", () => {
    const down = posting({ reviewReason: "taken_down" });
    expect(shownStatus(down)).toBe("rejected");
    expect(statusLine(down, i18n)).toContain("A moderator took it out of the feed");
    expect(shownStatus(posting({}))).toBe("published");
    expect(statusLine(posting({}), i18n)).toContain("Candidates see it until");
    // Any other review code on a live posting changes nothing.
    expect(shownStatus(posting({ reviewReason: "first_check", status: "pending_review" }))).toBe("pending_review");
  });

  it("says when a moderator undid the company's claim of a collected vacancy (M8)", () => {
    const unclaimed = posting({ status: "closed", closedReason: "other", reviewReason: "unclaimed", origin: "claimed", vacancyId: null });
    expect(shownStatus(unclaimed)).toBe("closed");
    expect(statusLine(unclaimed, i18n)).toBe(
      "A moderator returned it to the vacancies we collected. Applications you received stay in Applicants",
    );
    expect(statusLine(posting({ status: "closed", closedReason: "filled" }), i18n)).not.toContain("moderator");
  });
});
