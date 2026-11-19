import { describe, expect, it } from "vitest";
import type { AssistantView, NotificationItem } from "@/api/types";
import { createTranslator } from "@/i18n";
import { employerStatusLine } from "@/features/applications/status";
import { notificationTarget, notificationText } from "@/features/notifications/notifications";
import { levelOptions } from "@/features/settings/levels";
import { contactLinks, listSearch, stageActions, stageTone } from "./submissions";

const en = createTranslator("en");
const item = (kind: string, data: Record<string, unknown>): NotificationItem => ({
  id: kind,
  kind,
  data,
  deliveredVia: [],
  readAt: null,
  createdAt: "2026-11-18T08:00:00.000Z",
});

describe("applicant stages", () => {
  it("offers every other stage while open and nothing once final", () => {
    expect(stageActions("new")).toEqual(["shortlisted", "contacted", "interview", "offer", "hired", "rejected"]);
    expect(stageActions("interview")).toEqual(["shortlisted", "contacted", "offer", "hired", "rejected"]);
    for (const stage of ["rejected", "hired", "withdrawn"] as const) expect(stageActions(stage)).toEqual([]);
    expect(stageTone("viewed")).toBe("apricot");
    expect(stageTone("offer")).toBe("forest");
    expect(stageTone("withdrawn")).toBe("muted");
  });

  it("reads the list state from the URL with safe defaults", () => {
    expect(listSearch({})).toEqual({ stage: "all", page: 1 });
    expect(listSearch({ stage: "new", sort: "fit", band: "most", page: "3" })).toEqual({
      stage: "new",
      sort: "fit",
      band: "most",
      page: 3,
    });
    expect(listSearch({ sort: "oldest", band: "unreviewed" })).toEqual({ stage: "all", sort: "oldest", band: "unreviewed", page: 1 });
    // The old "coverage" order and unknown values fall back to the server's default.
    expect(listSearch({ stage: "hacked", sort: "coverage", band: "x", page: "-4" })).toEqual({ stage: "all", page: 1 });
  });
});

describe("contact buttons", () => {
  it("builds safe phone, Telegram and email links and drops everything else", () => {
    expect(
      contactLinks([
        { type: "phone", value: "+998 90 111-22-33" },
        { type: "telegram", value: "https://t.me/dilnoza_k" },
        { type: "email", value: "d@example.com" },
        { type: "linkedin", value: "https://linkedin.com/in/x" },
        { type: "phone", value: "javascript:alert(1)" },
        { type: "telegram", value: "@x" },
      ]),
    ).toEqual([
      { kind: "call", value: "+998 90 111-22-33", href: "tel:+998901112233" },
      { kind: "telegram", value: "@dilnoza_k", href: "https://t.me/dilnoza_k" },
      { kind: "email", value: "d@example.com", href: "mailto:d@example.com" },
    ]);
  });
});

describe("what the candidate sees from the employer", () => {
  it("names the employer's step and translates the rejection reason", () => {
    const at = "2026-11-18T08:00:00.000Z";
    expect(employerStatusLine(null, en)).toBeNull();
    expect(employerStatusLine({ stage: "new", reason: null, updatedAt: at }, en)).toBeNull();
    expect(employerStatusLine({ stage: "viewed", reason: null, updatedAt: at }, en)).toBe("Viewed by the employer");
    expect(employerStatusLine({ stage: "contacted", reason: null, updatedAt: at }, en)).toBe("Says they contacted you");
    expect(employerStatusLine({ stage: "rejected", reason: "position_filled", updatedAt: at }, en)).toBe("Not selected — position filled");
    for (const locale of ["ru", "uz-Latn", "uz-Cyrl"] as const) {
      const line = employerStatusLine({ stage: "rejected", reason: "other_candidate", updatedAt: at }, createTranslator(locale));
      expect(line).toBeTruthy();
      expect(line).not.toContain("other_candidate");
      expect(line).not.toContain("{");
    }
  });

  it("renders the new inbox kinds and links them to the right page", () => {
    expect(notificationText(item("employer_update", { stage: "rejected", reason: "position_filled", title: "Buxgalter" }), en)).toBe(
      "Buxgalter: not selected — position filled.",
    );
    expect(notificationText(item("employer_update", { stage: "interview", title: "Buxgalter" }), en)).toContain("interview");
    expect(notificationText(item("employer_update", { stage: "unknown_code", title: "Buxgalter" }), en)).toBe(
      "Buxgalter: the employer updated your application.",
    );
    expect(notificationText(item("employer_new_applicant", { title: "Buxgalter" }), en)).toBe("New applicant for “Buxgalter”.");
    expect(notificationText(item("employer_applicants_waiting", { waiting: 3 }), en)).toBe("3 applicants are waiting for an answer.");
    expect(notificationTarget(item("employer_new_applicant", { submissionId: "s/1" }))).toBe("/employer/applicants/s%2F1");
    expect(notificationTarget(item("employer_applicants_waiting", {}))).toBe("/employer/applicants");
    expect(notificationTarget(item("employer_update", { applicationId: "a1" }))).toBe("/applications/a1");
  });
});

describe("the platform channel in assistant settings", () => {
  it("allows only Send on approval and Autopilot", () => {
    const view = { autopilot: { unlocked: true } } as AssistantView;
    const options = levelOptions({ channel: "platform", chosen: 2, max: 3, effective: 2, lock: null }, view);
    expect(options.map((o) => [o.level, o.state, o.reason])).toEqual([
      [0, "locked-by-channel", "direct"],
      [1, "locked-by-channel", "direct"],
      [2, "chosen", null],
      [3, "allowed", null],
    ]);
    expect(en.t("settings.channelName.platform", { app: "ish" })).toBe("Employers on ish");
    expect(en.tCode("applications.evidence", "platform", { app: "ish" })).toBe("Sent · delivered on ish");
  });
});
