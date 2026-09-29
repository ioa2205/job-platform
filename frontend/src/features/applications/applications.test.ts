import { describe, expect, it } from "vitest";
import type { ApplicationListItem, ApplicationStatus } from "@/api/types";
import { applicationView, changesSummary, funnel, nextFollowUpDate, sendMode, trackerCounts, trackerRow } from "./status";

describe("application status", () => {
  it("routes every pipeline state to the correct view", () => {
    for (const status of ["preparing", "prepared"] as ApplicationStatus[]) expect(applicationView(status)).toBe("review");
    for (const status of ["approved", "sending"] as ApplicationStatus[]) expect(applicationView(status)).toBe("scheduled");
    for (const status of ["submitted", "submission_unconfirmed", "failed", "offer"] as ApplicationStatus[])
      expect(applicationView(status)).toBe("detail");
  });
  it("requires API permission to offer assistant sending", () => {
    expect(sendMode({ automatic: { available: true, reason: null } })).toBe("assistant");
    expect(sendMode({ automatic: { available: false, reason: "level" } })).toBe("candidate");
  });
  it("groups actionable and uncertain rows honestly", () => {
    const item = { status: "submission_unconfirmed", submittedAt: null } as ApplicationListItem;
    expect(trackerRow(item, Date.now())).toMatchObject({ group: "needs", dot: "hollow", action: "check" });
    expect(trackerRow({ ...item, status: "submitted" }, Date.now()).group).toBe("waiting");
    expect(trackerRow({ ...item, status: "withdrawn" }, Date.now()).group).toBe("closed");
  });
  it("counts only applications that reached employers", () => {
    expect(funnel({ prepared: 2, failed: 1, submitted: 3, responded: 2, interview: 1, offer: 1, rejected: 1 })).toEqual({
      sent: 8,
      replied: 4,
      interview: 2,
      offers: 1,
    });
    expect(trackerCounts({ prepared: 2, failed: 1, submitted: 3, responded: 2, interview: 1, offer: 1, rejected: 1 })).toEqual({
      needs: 7,
      waiting: 3,
      closed: 1,
    });
  });
  it("suggests follow-up seven days after submission", () => {
    expect(nextFollowUpDate("2026-09-20T10:00:00.000Z")).toBe("2026-09-27T10:00:00.000Z");
  });
  it("ends changes with the confirmed-facts promise", () => {
    expect(changesSummary(null)).toEqual([]);
    expect(
      changesSummary({
        summaryTailored: true,
        bulletsRewritten: 2,
        experienceIncluded: 1,
        experienceLeftOut: [],
        skillsShown: 1,
        skillsLeftOut: ["React"],
        removedClaims: 0,
      }),
    ).toEqual([{ key: "summary" }, { key: "bullets", count: 2 }, { key: "skills", count: 1 }, { key: "nothing" }]);
  });
});
