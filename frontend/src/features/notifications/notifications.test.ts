import { describe, expect, it } from "vitest";
import type { NotificationItem } from "@/api/types";
import { createTranslator } from "@/i18n";
import { dayGroups, notificationTarget, notificationText } from "./notifications";

const i18n = createTranslator("en");
const item = (kind: string, data: Record<string, unknown> = {}, createdAt = "2026-09-29T08:00:00.000Z"): NotificationItem => ({
  id: kind,
  kind,
  data,
  deliveredVia: [],
  readAt: null,
  createdAt,
});

describe("hiring workspace notifications", () => {
  it("names the company and translates the decision and reason codes", () => {
    const reviewed = (verification: string, reason: string | null = null) =>
      notificationText(item("employer_company_reviewed", { companyId: "c", companyName: "Oila", verification, reason }), i18n);
    expect(reviewed("verified")).toContain("Oila is verified");
    expect(reviewed("rejected", "details_mismatch")).toContain("the details didn’t match");
    expect(reviewed("rejected", "no_such_code")).toContain("another reason");
    expect(reviewed("unverified")).toContain("no longer marked as verified");
    expect(notificationText(item("admin_review_needed", { queue: "company" }), i18n)).toBe("A new company is waiting for verification.");
    expect(notificationText(item("admin_review_needed", { queue: "x" }), i18n)).toBe("Something new from me");
    expect(notificationTarget(item("employer_company_reviewed"))).toBe("/employer/company");
    expect(notificationTarget(item("admin_review_needed"))).toBe("/admin");
  });
});

describe("notification content", () => {
  it("renders known snapshots and a safe unknown fallback", () => {
    expect(notificationText(item("match", { title: "Designer", company: "Atlas" }), i18n)).toContain("Designer at Atlas");
    expect(notificationText(item("application_sent", { title: "Designer", test: true }), i18n)).toContain("not sent");
    expect(notificationText(item("unknown_future_kind"), i18n)).toBe("Something new from me");
  });
  it("routes to the right destination", () => {
    expect(notificationTarget(item("match", { vacancyId: "abc" }))).toBe("/jobs/abc");
    expect(notificationTarget(item("application_failed", { applicationId: "def" }))).toBe("/applications/def");
    expect(notificationTarget(item("mailbox_disconnected"))).toBe("/settings/account");
  });
  it("groups today and yesterday", () => {
    const now = new Date("2026-09-29T12:00:00.000Z").getTime();
    expect(dayGroups([item("match"), item("digest", {}, "2026-09-28T08:00:00.000Z")], now, i18n).map((group) => group.label)).toEqual([
      "Today",
      "Yesterday",
    ]);
  });
});
