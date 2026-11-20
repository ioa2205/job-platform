import type { Page } from "@playwright/test";
import type { Application, AssistantView, CatalogueRefresh, FeedItem, Profile, TodayView, User, VacancyView } from "../../src/api/types";
import type { Locale } from "../../src/i18n/locales";

const stamp = "2026-10-25T00:00:00Z";
const id = (n: number) => `11111111-1111-4111-8111-${String(n).padStart(12, "0")}`;
/** Isolated fake API. No backend, connectors, provider calls or submissions are reachable. */
export async function candidateFixture(page: Page, locale: Locale) {
  await page.addInitScript((language) => {
    localStorage.setItem("ui.locale", language);
  }, locale);
  const user: User = {
    id: id(999),
    email: "fixture@example.com",
    phone: null,
    displayName: "Aziza Karimova",
    avatarUrl: null,
    locale: locale === "ru" ? "ru" : locale === "en" ? "en" : "uz",
    role: "candidate",
    paused: false,
    onboardingStep: "cv",
    discoveryReady: false,
    telegram: { linked: false, username: null },
    google: { linked: false },
    hasPassword: true,
    homeWorkspace: "candidate",
    companies: [],
    createdAt: stamp,
  };
  const profile: Profile = {
    facts: [],
    documents: [],
    preferences: {
      targetRoles: [],
      salaryMin: null,
      salaryCurrency: "UZS",
      salaryPeriod: "month",
      salaryGross: null,
      hardRules: {},
      locations: [],
      workFormats: [],
      schedules: [],
      dealBreakers: [],
      blockedCompanies: [],
      alertMinScore: 75,
      instantAlerts: false,
      digestHour: null,
    },
  };
  const rows: FeedItem[] = Array.from({ length: 43 }, (_, i) => ({
    vacancy: {
      id: id(i + 1),
      title: `Frontend developer ${i + 1}`,
      company: `Company ${i + 1}`,
      salaryMin: i % 2 ? 6000000 : null,
      salaryMax: i % 2 ? 9000000 : null,
      salaryCurrency: i % 2 ? "UZS" : null,
      salaryPeriod: i % 2 ? "month" : null,
      salaryGross: null,
      salaryNegotiable: false,
      city: i % 3 ? "Tashkent" : null,
      workFormat: i % 2 ? "office" : "remote",
      schedule: null,
      flags: [],
      status: "active",
      firstSeenAt: stamp,
      lastCheckedAt: stamp,
      lastSeenAt: stamp,
      deadline: null,
      applyMethods: [{ type: "telegram", value: "recruiter_fixture" }],
      employer: null,
    },
    match: {
      id: id(i + 101),
      score: 65,
      level: "good",
      reasons: [],
      gaps: [],
      unknowns: [],
      excludedBy: null,
      decision: "none",
      skipReason: null,
      decidedAt: null,
      createdAt: stamp,
      assessment: {
        policyVersion: "candidate-assessment-1",
        dictionaryVersion: "candidate-signals-1",
        candidateVersion: "fixture-candidate",
        vacancyVersion: `fixture-${i}`,
        eligibility: "eligible",
        fit: "possible",
        confidence: "limited",
        readiness: "clarify",
        rank: 20,
        alignment: null,
        reasons: [{ code: "role_signal" }],
        uncertainties: [{ code: "candidate_evidence_limited" }, { code: "salary_not_stated" }],
        conflicts: [],
        evidence: [],
        nextAction: "add_facts",
      },
    },
  }));
  const detail = (row: FeedItem): VacancyView => ({
    match: row.match,
    vacancy: {
      ...row.vacancy,
      salaryText: null,
      salaryGross: null,
      locationText: null,
      experienceYearsMin: null,
      questions: [],
      translations: {},
      requirements: ["JavaScript"],
      responsibilities: ["Build user interfaces"],
      benefits: [],
      skills: ["JavaScript"],
      languagesRequired: [],
      applyMethods: [{ type: "telegram", value: "recruiter_fixture" }],
      employer: null,
      companyCard: null,
      deadline: null,
      postLanguage: "en",
      description: "Build user interfaces with JavaScript. Salary and remote eligibility are not stated.",
      extractedBy: "fixture",
      sources: [{ url: "https://example.com/jobs/fixture", sourceTitle: "Fixture source", kind: "telegram_channel", postedAt: stamp }],
    },
  });
  const assistant: AssistantView = {
    paused: false,
    testMode: true,
    channels: ["email", "telegram", "hh", "form", "url", "phone"].map((channel) => ({
      channel: channel as AssistantView["channels"][number]["channel"],
      chosen: 1,
      max: 1,
      effective: 1,
      lock: "coming_later",
    })),
    autopilot: { unlocked: false, reviewed: 0, required: 5, rules: { minScore: 80, salaryMin: null, allowUnknownSalary: false } },
    limits: { dailyLimit: 5, usedToday: 0, undoMinutes: 5, repeatEmployerDays: 60 },
  };
  let draft: { targetRole?: string; location?: string } | null = null;
  let application: Application | null = null;
  const searches: Array<{ id: string; name: string; filters: Record<string, unknown>; createdAt: string }> = [];
  let budget = 15;
  let timezone = "Asia/Tashkent";
  const hidden = new Set<string>();
  const requests: Array<{ path: string; method: string; body: unknown }> = [];
  const catalogue: { value?: CatalogueRefresh } = {};
  const unexpected: string[] = [];
  const actions = Array.from({ length: 4 }, (_, i) => ({
    id: `interview:${id(501 + i)}`,
    revision: "fixture-revision",
    kind: "interview" as const,
    title: `Interview ${i + 1}`,
    reason: "interview_soon",
    minutes: 15,
    destination: `/interviews/${id(501 + i)}`,
    readiness: "ready" as const,
    urgent: true,
    priority: 0,
    dueAt: new Date(Date.now() + 3600000 * (i + 1)).toISOString(),
  }));
  const plan = () => {
    const all = [
      ...actions,
      ...(application
        ? [
            {
              id: `review:${application.id}`,
              revision: "prepared",
              kind: "review",
              title: "Frontend developer 1",
              reason: "application_prepared",
              minutes: 5,
              destination: `/applications/${application.id}`,
              readiness: "ready",
              urgent: false,
              priority: 2,
              dueAt: null,
            },
          ]
        : []),
    ];
    const visible = all.filter((a) => !hidden.has(a.id));
    return {
      version: "candidate-day-1",
      localDate: "2026-10-25",
      timezone,
      budget,
      paused: false,
      primary: visible.slice(0, 3),
      urgentOverflow: visible.slice(3).filter((a) => a.urgent),
      hidden: all.filter((a) => hidden.has(a.id)),
      estimatedMinutes: visible.slice(0, 3).reduce((n, a) => n + a.minutes, 0),
    };
  };
  const today = (): TodayView => ({
    name: user.displayName,
    paused: false,
    overnight: { newVacancies: 43, newMatches: 43, leftOut: [] },
    prepared: [],
    topMatches: rows
      .filter((r) => r.match.decision === "none")
      .slice(0, 3)
      .map((r) => ({
        matchId: r.match.id,
        score: r.match.score,
        assessment: r.match.assessment,
        level: r.match.level,
        reasons: r.match.reasons,
        vacancy: r.vacancy,
      })),
    needsYou: { toReview: application ? 1 : 0, scheduled: 0, failed: 0, unconfirmed: 0 },
    nextInterview: null,
    last7Days: { matched: 43, applied: application ? 1 : 0, responses: 0, interviews: 0 },
    unreadNotifications: 0,
  });
  await page.route("**/api/v1/**", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname.replace("/api/v1", "");
    const method = req.method();
    const body = req.postDataJSON() as {
      targetRole?: string;
      location?: string;
      decision?: FeedItem["match"]["decision"];
      name?: string;
      filters?: Record<string, string | number | boolean>;
      budget?: number;
      timezone?: string;
      actionKey?: string;
      choice?: string;
    } | null;
    requests.push({ path, method, body });
    const send = (json: unknown, status = 200) => route.fulfill({ status, json });
    if (path === "/auth/me") return send({ user });
    if (path === "/auth/config")
      return send({
        telegramEnabled: false,
        botUsername: null,
        aiEnabled: false,
        googleEnabled: false,
        phoneEnabled: false,
        employerEnabled: false,
        employerPublic: false,
      });
    if (path === "/profile") return send(profile);
    if (path === "/assistant") return send(assistant);
    if (path === "/today") return send(today());
    if (path === "/notifications") return send({ items: [], unreadCount: 0, total: 0 });
    if (path === "/connections") return send({ items: [], googleConfigured: false });
    if (path === "/profile/answers") return send({ items: [], suggested: [] });
    if (path.startsWith("/analytics/")) return send({ accepted: true }, 202);
    if (path === "/discovery/draft") {
      if (method === "PUT") {
        draft = body!;
        return send({ saved: true });
      }
      return send({ draft });
    }
    if (path === "/discovery/setup") {
      user.discoveryReady = true;
      profile.preferences.targetRoles = [String(body?.targetRole)];
      return send({ user });
    }
    if (path === "/feed/refresh") {
      if (method === "POST" && catalogue.value) catalogue.value = { ...catalogue.value, state: "queued" };
      return send(catalogue.value ?? { state: "ready", revision: null, updatedAt: null });
    }
    if (path === "/feed") {
      const tab = url.searchParams.get("tab") ?? "new";
      const decisions: Record<string, string> = { new: "none", explore: "none", saved: "save", applied: "apply", skipped: "skip" };
      let items = rows.filter((r) => r.match.decision === decisions[tab]);
      const q = url.searchParams.get("q")?.toLowerCase();
      const location = url.searchParams.get("location")?.toLowerCase();
      const workFormat = url.searchParams.get("workFormat");
      const statedSalary = url.searchParams.get("statedSalary") === "true";
      const hasSearch = Boolean(q || location || (workFormat && workFormat !== "any") || statedSalary);
      if (tab === "new" && !hasSearch) items = items.filter((r) => r.match.level !== "low" && r.match.assessment?.fit !== "insufficient");
      if (q) items = items.filter((r) => `${r.vacancy.title} ${r.vacancy.company}`.toLowerCase().includes(q));
      if (location) items = items.filter((r) => (r.vacancy.city ?? "").toLowerCase().includes(location));
      if (workFormat && workFormat !== "any") items = items.filter((r) => r.vacancy.workFormat === workFormat);
      if (statedSalary) items = items.filter((r) => r.vacancy.salaryMin !== null);
      const offset = Number(url.searchParams.get("offset") ?? 0),
        limit = Number(url.searchParams.get("limit") ?? 20);
      return send({
        items: items.slice(offset, offset + limit),
        total: items.length,
        counts: {
          new: rows.filter((r) => r.match.decision === "none").length,
          explore: rows.filter((r) => r.match.decision === "none").length,
          saved: rows.filter((r) => r.match.decision === "save").length,
          applied: rows.filter((r) => r.match.decision === "apply").length,
          skipped: 0,
        },
        broadened: !!q,
        state: items.length ? "results" : "searching",
        ...(catalogue.value ? { refresh: catalogue.value } : {}),
      });
    }
    if (path.startsWith("/vacancies/")) {
      const row = rows.find((r) => r.vacancy.id === path.split("/")[2]);
      return row ? send(detail(row)) : send({ error: { code: "not_found" } }, 404);
    }
    if (path.startsWith("/matches/") && path.endsWith("/decision")) {
      const row = rows.find((r) => r.match.id === path.split("/")[2])!;
      row.match.decision = body?.decision ?? "none";
      return send({ match: row.match, application: null, applicationError: null });
    }
    if (path.startsWith("/matches/") && path.endsWith("/applications")) {
      const row = rows.find((r) => r.match.id === path.split("/")[2])!;
      row.match.decision = "apply";
      application = {
        id: id(801),
        vacancyId: row.vacancy.id,
        matchId: row.match.id,
        channel: "telegram",
        target: "recruiter_fixture",
        status: "prepared",
        language: "en",
        materials: {
          cv: {
            fullName: user.displayName,
            headline: null,
            contacts: [],
            summary: null,
            experience: [],
            education: [],
            skills: [],
            languages: [],
            certificates: [],
          },
          message: { subject: null, body: "I am interested in this opportunity." },
          answers: [],
          editedByCandidate: false,
        },
        check: null,
        generatedBy: "fixture",
        evidence: null,
        error: null,
        origin: "candidate",
        sendAt: null,
        submittedAt: null,
        statusChangedAt: stamp,
        createdAt: stamp,
        instructions: { channel: "telegram", target: "recruiter_fixture", link: "https://t.me/recruiter_fixture" },
        allowedStatuses: ["withdrawn"],
        automatic: { available: false, reason: "account_safety" },
        needsCandidate: [],
        changes: null,
      };
      return send({ application }, 201);
    }
    if (path === "/applications")
      return send({
        items: application ? [{ ...application, vacancy: rows[0]!.vacancy }] : [],
        total: application ? 1 : 0,
        counts: { needs: application ? 1 : 0, waiting: 0, closed: 0 },
      });
    if (path.startsWith("/applications/") && application) return send({ application });
    if (path === "/saved-searches" && method === "GET") return send({ items: searches });
    if (path === "/saved-searches" && method === "POST") {
      const item = { id: id(901), name: String(body?.name), filters: body?.filters ?? {}, createdAt: stamp };
      searches.push(item);
      return send(item, 201);
    }
    if (path.startsWith("/saved-searches/")) {
      const index = searches.findIndex((s) => s.id === path.split("/")[2]);
      if (method === "DELETE") {
        searches.splice(index, 1);
        return send({ deleted: true });
      }
      Object.assign(searches[index]!, body);
      return send(searches[index]);
    }
    if (path === "/daily-plan/settings") {
      budget = Number(body?.budget);
      timezone = String(body?.timezone ?? timezone);
      return send(plan());
    }
    if (path === "/daily-plan/choice") {
      if (body?.choice === "restore") hidden.delete(body.actionKey ?? "");
      else hidden.add(body?.actionKey ?? "");
      return send(plan());
    }
    if (path === "/daily-plan") return send(plan());
    unexpected.push(`${method} ${path}`);
    return send({ error: { code: "fixture_unexpected" } }, 500);
  });
  return { rows, requests, unexpected, searches, user, profile, catalogue };
}
