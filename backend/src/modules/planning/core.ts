/** Read-only deterministic planning. No AI, messages, document generation or domain mutations. */
export const PLANNER_VERSION = "candidate-day-1";
export type PlanAction = {
  id: string;
  revision: string;
  kind: "interview" | "deadline" | "attention" | "review" | "follow_up" | "clarify" | "discover";
  title: string;
  reason: string;
  minutes: number;
  destination: string;
  readiness: "ready" | "needs_you" | "handoff";
  urgent: boolean;
  priority: number;
  dueAt: string | null;
};
export type PlanChoice = { actionKey: string; revision: string; choice: "snooze" | "dismiss"; until: Date | null };
export type PlanInput = {
  accountId: string;
  now: Date;
  timezone: string;
  budget: 5 | 15 | 30;
  paused: boolean;
  interviews: Array<{ id: string; title: string; startsAt: Date; updatedAt: Date; status: string }>;
  applications: Array<{
    id: string;
    title: string;
    status: string;
    updatedAt: Date;
    submittedAt: Date | null;
    followUpSentAt: Date | null;
    vacancyActive: boolean;
  }>;
  jobs: Array<{
    id: string;
    matchId: string;
    title: string;
    revision: string;
    deadline: Date | null;
    readiness: string;
    hasUncertainty: boolean;
    active: boolean;
    relevant?: boolean;
    saved?: boolean;
  }>;
  choices: PlanChoice[];
};

export function localDate(now: Date, timezone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}
export function planDay(input: PlanInput) {
  const { now, timezone, budget, paused } = input;
  const candidates: PlanAction[] = [];
  const add = (a: PlanAction) => candidates.push(a);
  const futureWindow = (at: Date, hours: number) =>
    at.getTime() >= now.getTime() - 3600000 && at.getTime() <= now.getTime() + hours * 3600000;
  for (const i of input.interviews)
    if (i.status === "scheduled" && futureWindow(i.startsAt, 48)) {
      add({
        id: `interview:${i.id}`,
        revision: `${i.updatedAt.toISOString()}:${i.startsAt.toISOString()}`,
        kind: "interview",
        title: i.title,
        reason: "interview_soon",
        minutes: 15,
        destination: `/interviews/${i.id}`,
        readiness: "ready",
        urgent: futureWindow(i.startsAt, 24),
        priority: 0,
        dueAt: i.startsAt.toISOString(),
      });
    }
  for (const job of input.jobs)
    if (
      job.active &&
      job.relevant !== false &&
      (!paused || job.saved) &&
      job.deadline &&
      job.deadline > now &&
      futureWindow(job.deadline, 48)
    ) {
      add({
        id: `deadline:${job.id}`,
        revision: `${job.revision}:${job.deadline.toISOString()}`,
        kind: "deadline",
        title: job.title,
        reason: "deadline_soon",
        minutes: 10,
        destination: `/jobs/${job.id}`,
        readiness: job.readiness === "ready" ? "ready" : "needs_you",
        urgent: futureWindow(job.deadline, 24),
        priority: 0,
        dueAt: job.deadline.toISOString(),
      });
    }
  for (const a of input.applications) {
    const revision = `${a.status}:${a.updatedAt.toISOString()}`;
    if (["failed", "submission_unconfirmed"].includes(a.status))
      add({
        id: `attention:${a.id}`,
        revision,
        kind: "attention",
        title: a.title,
        reason: a.status === "submission_unconfirmed" ? "check_submission" : "failed_submission",
        minutes: 5,
        destination: `/applications/${a.id}`,
        readiness: "needs_you",
        urgent: true,
        priority: 1,
        dueAt: null,
      });
    else if (a.status === "prepared" && a.vacancyActive)
      add({
        id: `review:${a.id}`,
        revision,
        kind: "review",
        title: a.title,
        reason: "application_prepared",
        minutes: 5,
        destination: `/applications/${a.id}`,
        readiness: "ready",
        urgent: false,
        priority: 2,
        dueAt: null,
      });
    else if (["submitted", "viewed"].includes(a.status) && a.submittedAt && !a.followUpSentAt) {
      const ageDays = (Date.parse(localDate(now, timezone)) - Date.parse(localDate(a.submittedAt, timezone))) / 86400000;
      if (ageDays >= 7)
        add({
          id: `follow_up:${a.id}`,
          revision,
          kind: "follow_up",
          title: a.title,
          reason: "follow_up_due",
          minutes: 5,
          destination: `/applications/${a.id}`,
          readiness: "needs_you",
          urgent: false,
          priority: 3,
          dueAt: null,
        });
    }
  }
  if (!paused) {
    const clarification = input.jobs.find((j) => j.active && j.relevant !== false && j.hasUncertainty);
    if (clarification)
      add({
        id: `clarify:${clarification.matchId}`,
        revision: clarification.revision,
        kind: "clarify",
        title: clarification.title,
        reason: "useful_clarification",
        minutes: 5,
        destination: `/jobs/${clarification.id}`,
        readiness: "needs_you",
        urgent: false,
        priority: 4,
        dueAt: null,
      });
    if (input.jobs.some((j) => j.active))
      add({
        id: `discover:${input.accountId}`,
        revision: localDate(now, timezone),
        kind: "discover",
        title: "",
        reason: "explore_opportunities",
        minutes: 5,
        destination: "/jobs?tab=explore",
        readiness: "ready",
        urgent: false,
        priority: 5,
        dueAt: null,
      });
  }
  // One job/application destination per plan; the most important domain action wins.
  candidates.sort(
    (a, b) =>
      Number(b.urgent) - Number(a.urgent) ||
      a.priority - b.priority ||
      (a.dueAt ?? "9999").localeCompare(b.dueAt ?? "9999") ||
      a.id.localeCompare(b.id),
  );
  const seen = new Set<string>();
  const all = candidates.filter((a) => {
    if (seen.has(a.destination)) return false;
    seen.add(a.destination);
    return true;
  });
  const hidden: PlanAction[] = [];
  const visible = all.filter((a) => {
    const choice = input.choices.find((c) => c.actionKey === a.id && c.revision === a.revision);
    if (choice && (choice.choice === "dismiss" || (choice.until && choice.until > now))) {
      hidden.push(a);
      return false;
    }
    return true;
  });
  const primary: PlanAction[] = [];
  const urgentOverflow: PlanAction[] = [];
  let remaining = budget;
  for (const a of visible) {
    if (primary.length < 3 && (a.urgent || a.minutes <= remaining)) {
      primary.push(a);
      remaining -= a.minutes;
    } else if (a.urgent) urgentOverflow.push(a);
  }
  return {
    version: PLANNER_VERSION,
    localDate: localDate(now, timezone),
    timezone,
    budget,
    paused,
    primary,
    urgentOverflow,
    hidden,
    all,
    estimatedMinutes: primary.reduce((n, a) => n + a.minutes, 0),
  };
}
