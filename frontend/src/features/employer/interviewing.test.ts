import { describe, expect, it } from "vitest";
import type { NotificationItem } from "@/api/types";
import { notificationTarget, notificationText } from "@/features/notifications/notifications";
import { createTranslator } from "@/i18n";
import { calendarGroups, dayIso, localDay, needsOutcome, offerPay, offerProblem } from "./interviewing";
import { slotsProblem } from "./invites";

const HOUR = 3_600_000;
const DAY = 86_400_000;
const i18n = createTranslator("en");
const item = (kind: string, data: Record<string, unknown>): NotificationItem => ({
  id: kind,
  kind,
  data,
  deliveredVia: [],
  readAt: null,
  createdAt: "2026-11-18T08:00:00.000Z",
});

describe("offered times (H7)", () => {
  const now = Date.parse("2026-11-18T08:00:00.000Z");
  const at = (ms: number) => new Date(now + ms).toISOString();

  it("checks each time as before and keeps them 30 minutes apart", () => {
    expect(slotsProblem([at(2 * HOUR), at(3 * HOUR), at(4 * HOUR)], now)).toBeNull();
    expect(slotsProblem([at(2 * HOUR), at(2 * HOUR + 29 * 60_000)], now)).toBe("tooClose");
    // The order they were entered in doesn't matter.
    expect(slotsProblem([at(5 * HOUR), at(2 * HOUR), at(5 * HOUR + 10 * 60_000)], now)).toBe("tooClose");
    expect(slotsProblem([at(2 * HOUR), at(30 * 60_000)], now)).toBe("soon");
    expect(slotsProblem([at(2 * HOUR), at(61 * DAY)], now)).toBe("far");
  });

  it("lets a booked interview with someone added start from now", () => {
    expect(slotsProblem([at(10 * 60_000)], now)).toBe("soon");
    expect(slotsProblem([at(10 * 60_000)], now, 0)).toBeNull();
    expect(slotsProblem([at(-60_000)], now, 0)).toBe("soon");
  });
});

describe("the calendar (H7)", () => {
  // A Wednesday morning, local time.
  const now = new Date(2026, 10, 18, 9, 0).getTime();
  const row = (d: Date) => ({ invite: { startsAt: d.toISOString() } });

  it("groups by today, the rest of the week to Sunday, and later, soonest first", () => {
    const tonight = row(new Date(2026, 10, 18, 22, 0));
    const earlier = row(new Date(2026, 10, 18, 8, 0));
    const sunday = row(new Date(2026, 10, 22, 23, 30));
    const monday = row(new Date(2026, 10, 23, 0, 0));
    const groups = calendarGroups([monday, tonight, sunday, earlier], now);
    expect(groups.today).toEqual([earlier, tonight]);
    expect(groups.week).toEqual([sunday]);
    expect(groups.later).toEqual([monday]);
  });

  it("asks how it went once an agreed interview has started and has no outcome", () => {
    const started = { status: "accepted", startsAt: new Date(now - HOUR).toISOString(), outcome: null };
    expect(needsOutcome(started, now)).toBe(true);
    expect(needsOutcome({ ...started, outcome: "offer" }, now)).toBe(false);
    expect(needsOutcome({ ...started, status: "proposed" }, now)).toBe(false);
    expect(needsOutcome({ ...started, startsAt: new Date(now + HOUR).toISOString() }, now)).toBe(false);
  });
});

describe("offers (H7)", () => {
  const now = new Date(2026, 10, 18, 9, 0).getTime();

  it("needs the pay and an answer-by date from tomorrow to 14 days ahead, like the API", () => {
    expect(localDay(now)).toBe("2026-11-18");
    expect(offerProblem({ amount: 0, answerBy: "2026-11-25" }, now)).toBe("amountRequired");
    expect(offerProblem({ amount: 1.5, answerBy: "2026-11-25" }, now)).toBe("amountRequired");
    expect(offerProblem({ amount: 9_000_000, answerBy: "2026-11-18" }, now)).toBe("answerByRange");
    expect(offerProblem({ amount: 9_000_000, answerBy: "2026-11-19" }, now)).toBeNull();
    expect(offerProblem({ amount: 9_000_000, answerBy: "2026-12-02" }, now)).toBeNull();
    expect(offerProblem({ amount: 9_000_000, answerBy: "2026-12-03" }, now)).toBe("answerByRange");
    expect(offerProblem({ amount: 9_000_000, answerBy: "" }, now)).toBe("answerByRange");
  });

  it("writes the pay as one line, with the tax when it was said", () => {
    expect(offerPay({ amount: 9_000_000, currency: "UZS", period: "month", gross: null }, i18n)).toBe("9M UZS a month");
    expect(offerPay({ amount: 1500, currency: "USD", period: "month", gross: true }, i18n)).toBe("$1,500 a month, before tax");
    expect(offerPay({ amount: 1500, currency: "USD", period: "month", gross: false }, i18n)).toContain("after tax");
    expect(dayIso("2026-11-25")).toBe("2026-11-25T12:00:00");
  });
});

describe("interview and offer notifications (H7)", () => {
  it("reminds the team, asks how it went and passes on the candidate's answer, with no name", () => {
    const base = { companyId: "c", submissionId: "s1", inviteId: "i", title: "Cook" };
    const reminder = item("employer_interview_reminder", { ...base, startsAt: "2026-11-18T10:00:00.000Z", format: "online" });
    expect(notificationText(reminder, i18n)).toContain("In two hours: interview for “Cook”");
    expect(notificationTarget(reminder)).toBe("/employer/applicants/s1");
    const outcome = item("employer_interview_outcome", { ...base, startsAt: "2026-11-18T10:00:00.000Z" });
    expect(notificationText(outcome, i18n)).toBe("How did the interview for “Cook” go?");
    expect(notificationTarget(outcome)).toBe("/employer/applicants/s1");
    const answered = (answer: string) => item("employer_offer_answered", { ...base, offerId: "o", answer });
    expect(notificationText(answered("accepted"), i18n)).toBe("The applicant for “Cook” accepted your offer.");
    expect(notificationText(answered("discuss"), i18n)).toContain("would like to talk");
    expect(notificationText(answered("declined"), i18n)).toContain("declined");
    expect(notificationText(answered("expired"), i18n)).toContain("no answer in time");
    expect(notificationText(answered("nonsense"), i18n)).toBe("Something new from me");
    expect(notificationTarget(answered("accepted"))).toBe("/employer/applicants/s1");
  });

  it("tells the candidate about an offer and its withdrawal, and opens their application", () => {
    const offer = (event: string) =>
      item("employer_offer", { applicationId: "a1", offerId: "o", event, answerBy: "2026-11-25", title: "Cook", vacancyId: "v" });
    expect(notificationText(offer("sent"), i18n)).toMatch(/^Cook: you have a job offer\. Answer by .*25/);
    expect(notificationText(offer("withdrawn"), i18n)).toBe("Cook: the employer withdrew their offer.");
    expect(notificationTarget(offer("sent"))).toBe("/applications/a1");
  });
});
