import { describe, expect, it, vi } from "vitest";
vi.mock("../src/ai/index.js", () => {
  throw new Error("Planning must never load AI");
});
import { planDay, type PlanInput } from "../src/modules/planning/core.js";
const now = new Date("2026-10-25T19:30:00Z");
const input = (over: Partial<PlanInput> = {}): PlanInput => ({
  accountId: "a",
  now,
  timezone: "Asia/Tashkent",
  budget: 5,
  paused: false,
  interviews: [],
  applications: [],
  jobs: [],
  choices: [],
  ...over,
});
describe("deterministic daily planning", () => {
  it("allows an empty day and uses the candidate timezone", () => {
    expect(planDay(input()).primary).toEqual([]);
    expect(planDay(input()).localDate).toBe("2026-10-26");
  });
  it("retains all urgent work, even over budget and over three actions", () => {
    const interviews = Array.from({ length: 5 }, (_, i) => ({
      id: String(i),
      title: "Interview",
      startsAt: new Date(now.getTime() + (i + 1) * 3600000),
      updatedAt: now,
      status: "scheduled",
    }));
    const p = planDay(input({ interviews }));
    expect(p.primary).toHaveLength(3);
    expect(p.urgentOverflow).toHaveLength(2);
    expect(p.estimatedMinutes).toBe(45);
    expect(p).toEqual(planDay(input({ interviews })));
  });
  it("honors snooze/dismiss only while the domain revision still agrees", () => {
    const apps = [
      {
        id: "a",
        title: "Job",
        status: "submission_unconfirmed",
        updatedAt: now,
        submittedAt: null,
        followUpSentAt: null,
        vacancyActive: true,
      },
    ];
    const first = planDay(input({ applications: apps })).primary[0]!;
    const choices = [{ actionKey: first.id, revision: first.revision, choice: "dismiss" as const, until: null }];
    expect(planDay(input({ applications: apps, choices })).primary).toHaveLength(0);
    expect(planDay(input({ applications: [{ ...apps[0]!, status: "prepared" }], choices })).primary[0]?.kind).toBe("review");
    expect(planDay(input({ applications: [{ ...apps[0]!, status: "submitted", submittedAt: now }], choices })).primary).toHaveLength(0);
  });
  it("reconciles expired jobs, moved interviews and paused discovery", () => {
    const p = planDay(
      input({
        paused: true,
        jobs: [
          { id: "v", matchId: "m", title: "Job", revision: "1", deadline: now, readiness: "ready", hasUncertainty: true, active: false },
        ],
        interviews: [
          { id: "i", title: "Interview", startsAt: new Date(now.getTime() + 72 * 3600000), updatedAt: now, status: "scheduled" },
        ],
      }),
    );
    expect(p.primary).toHaveLength(0);
  });
  it("does not offer blind retry for an unknown submission", () => {
    const p = planDay(
      input({
        applications: [
          {
            id: "a",
            title: "Job",
            status: "submission_unconfirmed",
            updatedAt: now,
            submittedAt: null,
            followUpSentAt: null,
            vacancyActive: true,
          },
        ],
      }),
    );
    expect(p.primary[0]?.reason).toBe("check_submission");
    expect(p.primary[0]?.destination).toBe("/applications/a");
  });
  it("restores a snoozed action when its time arrives", () => {
    const interviews = [
      { id: "i", title: "Interview", startsAt: new Date(now.getTime() + 6 * 3600000), updatedAt: now, status: "scheduled" },
    ];
    const action = planDay(input({ interviews })).primary[0]!;
    const choices = [
      { actionKey: action.id, revision: action.revision, choice: "snooze" as const, until: new Date(now.getTime() + 3600000) },
    ];
    expect(planDay(input({ interviews, choices })).primary).toHaveLength(0);
    expect(planDay(input({ interviews, choices, now: new Date(now.getTime() + 2 * 3600000) })).primary[0]?.id).toBe(action.id);
  });
  it("does not fill urgent work from unrelated catalogue deadlines", () => {
    const jobs = [
      {
        id: "v",
        matchId: "m",
        title: "Unrelated",
        revision: "1",
        deadline: new Date(now.getTime() + 3600000),
        readiness: "ready",
        hasUncertainty: true,
        active: true,
        relevant: false,
      },
    ];
    const p = planDay(input({ jobs }));
    expect(p.primary.map((a) => a.kind)).toEqual(["discover"]);
    expect(p.urgentOverflow).toEqual([]);
  });
});
