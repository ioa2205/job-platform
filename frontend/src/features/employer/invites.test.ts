import { describe, expect, it } from "vitest";
import type { NotificationItem } from "@/api/types";
import { createTranslator } from "@/i18n";
import { notificationTarget, notificationText } from "@/features/notifications/notifications";
import { inviteTimeProblem, isHttpsLink, liveInvite } from "./invites";

const HOUR = 3_600_000;
const DAY = 86_400_000;
const now = Date.parse("2026-11-18T08:00:00.000Z");
const at = (ms: number) => new Date(now + ms).toISOString();
const item = (kind: string, data: Record<string, unknown>): NotificationItem => ({
  id: kind,
  kind,
  data,
  deliveredVia: [],
  readAt: null,
  createdAt: "2026-11-18T08:00:00.000Z",
});

describe("interview invitations", () => {
  it("accepts a time from one hour to 60 days ahead, like the API", () => {
    expect(inviteTimeProblem(at(30 * 60_000), now)).toBe("soon");
    expect(inviteTimeProblem("not a date", now)).toBe("soon");
    expect(inviteTimeProblem(at(HOUR), now)).toBeNull();
    expect(inviteTimeProblem(at(60 * DAY), now)).toBeNull();
    expect(inviteTimeProblem(at(61 * DAY), now)).toBe("far");
  });

  it("takes https meeting links only, without spaces or line breaks", () => {
    expect(isHttpsLink("https://meet.example.com/abc")).toBe(true);
    expect(isHttpsLink("http://meet.example.com/abc")).toBe(false);
    expect(isHttpsLink("javascript:alert(1)")).toBe(false);
    expect(isHttpsLink("https://meet.example.com/a\r\nATTENDEE:x")).toBe(false);
    expect(isHttpsLink("https://meet.example.com/a b")).toBe(false);
    expect(isHttpsLink("https://user:pass@meet.example.com/a")).toBe(false);
  });

  it("finds the invitation still in play", () => {
    expect(liveInvite([{ status: "declined" }, { status: "cancelled" }])).toBeUndefined();
    expect(liveInvite([{ status: "proposed" }, { status: "cancelled" }])).toEqual({ status: "proposed" });
    expect(liveInvite([{ status: "expired" }, { status: "accepted" }])).toEqual({ status: "accepted" });
  });

  it("renders the new inbox kinds in every language and links them", () => {
    const startsAt = "2026-12-01T09:00:00.000Z";
    for (const locale of ["en", "ru", "uz-Latn", "uz-Cyrl"] as const) {
      const i18n = createTranslator(locale);
      const invite = item("interview_invite", { applicationId: "a1", startsAt, title: "Buxgalter", company: "Oila Market" });
      const cancelled = item("interview_invite_cancelled", { applicationId: "a1", startsAt, title: "Buxgalter", accepted: true });
      const accepted = item("employer_invite_answered", { submissionId: "s1", answer: "accepted", startsAt, title: "Buxgalter" });
      const declined = item("employer_invite_answered", {
        submissionId: "s1",
        answer: "declined",
        reason: "not_interested",
        startsAt,
        title: "Buxgalter",
      });
      for (const n of [invite, cancelled, accepted, declined]) {
        const text = notificationText(n, i18n);
        expect(text).toContain("Buxgalter");
        expect(text).not.toMatch(/\{\w+\}/);
        expect(text).not.toContain(i18n.t("notifications.kind.unknown"));
      }
      expect(notificationText(declined, i18n)).toContain(i18n.t("employer.invites.declineReason.not_interested"));
    }
    expect(notificationTarget(item("interview_invite", { applicationId: "a1" }))).toBe("/applications/a1");
    expect(notificationTarget(item("interview_invite_cancelled", { applicationId: "a1" }))).toBe("/applications/a1");
    expect(notificationTarget(item("employer_invite_answered", { submissionId: "s1" }))).toBe("/employer/applicants/s1");
  });
});
