import { describe, expect, it } from "vitest";
import type { NotificationItem } from "@/api/types";
import { notificationTarget, notificationText } from "@/features/notifications/notifications";
import { createTranslator } from "@/i18n";
import { navItemsFor } from "./nav";
import { activityLine, isDeciding, isTeam, keptMentions, mentionAt, suggestions, type ActivityItem } from "./teamwork";
import type { Member } from "./types";

const member = (userId: string, displayName: string | null, role: Member["role"] = "recruiter"): Member =>
  ({ userId, displayName, role, joinedAt: "2026-11-01T00:00:00.000Z" }) as Member;

const aziz = member("u1", "Aziz Rahimov", "owner");
const dilnoza = member("u2", "Dilnoza Yusupova");
const bekzod = member("u3", "Bekzod Aliyev", "interviewer");
const nameless = member("u4", null);
const team = [aziz, dilnoza, bekzod, nameless];

describe("roles (H12)", () => {
  it("lets owners and recruiters decide and shows team features from two members", () => {
    expect([isDeciding("owner"), isDeciding("recruiter"), isDeciding("interviewer")]).toEqual([true, true, false]);
    expect(isTeam([aziz])).toBe(false);
    expect(isTeam([aziz, dilnoza])).toBe(true);
  });

  it("gives interviewers only Applicants and Interviews", () => {
    expect(navItemsFor("interviewer").map((i) => i.to)).toEqual(["/employer/applicants", "/employer/interviews"]);
    expect(navItemsFor("recruiter")).toHaveLength(5);
  });
});

describe("mentions (H12)", () => {
  it("finds the mention at the caret", () => {
    expect(mentionAt("Call her @Dil", 13)).toEqual({ query: "Dil", start: 9 });
    expect(mentionAt("@", 1)).toEqual({ query: "", start: 0 });
    expect(mentionAt("mail me@example", 15)).toBeNull();
    expect(mentionAt("@Dil and more", 13)).toBeNull();
    expect(mentionAt("Ўртоқ @Дил", 10)).toEqual({ query: "Дил", start: 6 });
  });

  it("suggests named colleagues who can open the applicant, never yourself", () => {
    const all = () => true;
    expect(suggestions(team, "", "u1", all).map((m) => m.userId)).toEqual(["u2", "u3"]);
    expect(suggestions(team, "yus", "u1", all).map((m) => m.userId)).toEqual(["u2"]);
    expect(suggestions(team, "", "u1", (m) => isDeciding(m.role)).map((m) => m.userId)).toEqual(["u2"]);
  });

  it("tells only the colleagues still named in the text", () => {
    expect(keptMentions("@Dilnoza Yusupova please call", [dilnoza, bekzod])).toEqual(["u2"]);
    expect(keptMentions("no one", [dilnoza])).toEqual([]);
  });
});

describe("activity and the inbox (H12)", () => {
  const i18n = createTranslator("en");
  const entry = (over: Partial<ActivityItem>): ActivityItem => ({
    id: "e1",
    type: "submission.stage_changed",
    at: "2026-11-20T09:00:00.000Z",
    byName: "Aziz Rahimov",
    submissionId: "s1",
    fullName: "Karimova Dilnoza",
    stage: "shortlisted",
    outcome: null,
    count: null,
    ...over,
  });

  it("says who did what to whom", () => {
    expect(activityLine(entry({}), i18n)).toBe("Aziz Rahimov moved Karimova Dilnoza to Shortlisted");
    expect(activityLine(entry({ type: "employer.applicants_added", count: 3, byName: null, fullName: null }), i18n)).toBe(
      "A former colleague added 3 applicants",
    );
    expect(activityLine(entry({ type: "submission.note_added", fullName: null }), i18n)).toBe(
      "Aziz Rahimov added a note about an applicant",
    );
  });

  it("names the mention without the note and opens the applicant", () => {
    const item: NotificationItem = {
      id: "n1",
      kind: "employer_mention",
      data: { companyId: "c1", submissionId: "s1", noteId: "x", title: "Buxgalter", by: "Aziz Rahimov" },
      deliveredVia: [],
      readAt: null,
      createdAt: "2026-11-20T09:00:00.000Z",
    };
    expect(notificationText(item, i18n)).toBe("Aziz Rahimov mentioned you in a note about an applicant for “Buxgalter”.");
    expect(notificationText({ ...item, data: { ...item.data, by: null } }, i18n)).toMatch(/^A colleague mentioned you/);
    expect(notificationTarget(item)).toBe("/employer/applicants/s1");
    for (const locale of ["ru", "uz-Latn", "uz-Cyrl"] as const) {
      expect(notificationText(item, createTranslator(locale))).toContain("Buxgalter");
    }
  });
});
