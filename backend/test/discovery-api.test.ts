import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
vi.hoisted(() => {
  process.env.CANDIDATE_ASSESSMENT_MODE = "enabled";
});
import { and, eq, sql } from "drizzle-orm";
import { readFileSync } from "node:fs";
import { config } from "../src/config.js";
import { db, sqlClient } from "../src/db/client.js";
import {
  aiUsage,
  applications,
  dailyPlanChoices,
  facts,
  interviews,
  listings,
  matches,
  preferences,
  savedSearches,
  sources,
  users,
  vacancies,
  vacancyListings,
} from "../src/db/schema.js";
import { stopQueue } from "../src/jobs/queue.js";
import { buildProfile, matchUser } from "../src/modules/matching/service.js";
import { scoreMatch } from "../src/modules/matching/score.js";
import { refreshCatalogue } from "../src/modules/matching/catalogue.js";
import { Client, newApp, resetDb } from "./helpers.js";
import { addVacancy, signedIn, EMAIL_VACANCY, PASSWORD } from "./fixtures.js";
let app: Awaited<ReturnType<typeof newApp>>;
beforeAll(async () => {
  app = await newApp();
});
beforeEach(async () => {
  config.CANDIDATE_ASSESSMENT_MODE = "enabled";
  await resetDb();
});
afterAll(async () => {
  await app.close();
  await stopQueue();
  await sqlClient.end();
});
async function account(email: string) {
  const c = await signedIn(app, email);
  const me = (await c.req("GET", "/api/v1/auth/me")).body.user;
  return { c, id: me.id as string };
}
async function jobs(n = 67, ownerUserId: string | null = null) {
  return db
    .insert(vacancies)
    .values(
      Array.from({ length: n }, (_, i) => ({
        title: i % 2 ? "Unrelated driver" : "Бухгалтер",
        description: i % 2 ? "Deliver parcels" : "Hisob yuritish",
        skills: i % 2 ? [] : ["Excel"],
        company: `Generated ${i}`,
        fingerprint: `generated-${i}-${ownerUserId}`,
        searchText: `generated ${i}`,
        ownerUserId,
        applyMethods: [{ type: "email" as const, value: "hr@example.com" }],
      })),
    )
    .returning();
}
describe("isolated candidate discovery, persistence and access control", () => {
  it("preserves low eligible matches across all pages and rematching decisions", async () => {
    const { c, id } = await account("explore@example.com");
    await jobs();
    expect((await c.req("POST", "/api/v1/discovery/setup", { targetRole: "Accountant" })).status).toBe(200);
    // Setup returns a bounded first page; the worker subsequently completes the full catalogue.
    await refreshCatalogue(id);
    const ids: string[] = [];
    for (let offset = 0; offset < 67; offset += 10) {
      const r = await c.req("GET", `/api/v1/feed?tab=explore&limit=10&offset=${offset}`);
      expect(r.status).toBe(200);
      ids.push(...r.body.items.map((i: any) => i.vacancy.id));
    }
    expect(new Set(ids).size).toBe(67);
    const [match] = await db.select().from(matches).where(eq(matches.userId, id));
    await c.req("POST", `/api/v1/matches/${match!.id}/decision`, { decision: "save" });
    await matchUser(id);
    expect((await db.query.matches.findFirst({ where: eq(matches.id, match!.id) }))?.decision).toBe("save");
    expect((await db.select().from(aiUsage)).length).toBe(0);
  });
  it("isolates private/manual vacancies from another account, detail and anonymous feed", async () => {
    const a = await account("private-a@example.com"),
      b = await account("private-b@example.com");
    const [privateJob] = await jobs(1, a.id);
    await matchUser(a.id);
    await matchUser(b.id);
    expect((await a.c.req("GET", `/api/v1/vacancies/${privateJob!.id}`)).status).toBe(200);
    expect((await b.c.req("GET", `/api/v1/vacancies/${privateJob!.id}`)).status).toBe(404);
    expect((await b.c.req("GET", "/api/v1/feed?tab=explore")).body.total).toBe(0);
    expect((await new Client(app).req("GET", "/api/v1/feed")).status).toBe(401);
    const manualA = await a.c.req("POST", "/api/v1/vacancies/manual", { text: EMAIL_VACANCY });
    const manualB = await b.c.req("POST", "/api/v1/vacancies/manual", { text: EMAIL_VACANCY });
    expect(manualA.status).toBe(200);
    expect(manualB.status).toBe(200);
    expect(manualA.body.vacancyId).not.toBe(manualB.body.vacancyId);
    expect((await b.c.req("GET", `/api/v1/vacancies/${manualA.body.vacancyId}`)).status).toBe(404);
  });
  it("resumes a minimal setup, keeps settings and makes no applications", async () => {
    const { c, id } = await account("setup@example.com");
    await db.insert(preferences).values({ userId: id, targetRoles: ["Buxgalter"], salaryMin: 9000000, instantAlerts: false });
    expect((await c.req("PUT", "/api/v1/discovery/draft", { targetRole: "Accountant", location: "Toshkent" })).status).toBe(200);
    expect((await c.req("GET", "/api/v1/discovery/draft")).body.draft.targetRole).toBe("Accountant");
    const setup = await c.req("POST", "/api/v1/discovery/setup", { targetRole: "Another role" });
    expect(setup.body.user.discoveryReady).toBe(true);
    expect(setup.body.user.onboardingStep).toBe("cv");
    const p = await db.query.preferences.findFirst({ where: eq(preferences.userId, id) });
    expect(p?.targetRoles).toEqual(["Buxgalter"]);
    expect(p?.salaryMin).toBe(9000000);
    expect(p?.instantAlerts).toBe(false);
    expect(await db.select().from(applications)).toHaveLength(0);
  });
  it("validates search, includes unknown salaries, and privately saves/edits/removes filters", async () => {
    const a = await account("search-a@example.com"),
      b = await account("search-b@example.com");
    await jobs(3);
    await matchUser(a.id);
    const r = await a.c.req("GET", "/api/v1/feed?tab=explore&q=accountant&salaryMin=5000000");
    expect(r.status).toBe(200);
    expect(r.body.total).toBe(2);
    expect((await a.c.req("GET", "/api/v1/feed?tab=explore&statedSalary=true")).body.total).toBe(0);
    expect((await a.c.req("GET", "/api/v1/feed?days=-5")).status).toBe(400);
    const save = await a.c.req("POST", "/api/v1/saved-searches", { name: "My roles", filters: { tab: "explore", q: "accountant" } });
    expect(save.status).toBe(201);
    expect((await b.c.req("GET", "/api/v1/saved-searches")).body.items).toEqual([]);
    expect((await b.c.req("DELETE", `/api/v1/saved-searches/${save.body.id}`)).status).toBe(404);
    expect(
      (
        await a.c.req("PATCH", `/api/v1/saved-searches/${save.body.id}`, {
          name: "Renamed",
          filters: { tab: "explore", workFormat: "remote" },
        })
      ).status,
    ).toBe(200);
    expect((await a.c.req("DELETE", `/api/v1/saved-searches/${save.body.id}`)).status).toBe(200);
    expect(await db.select().from(savedSearches)).toHaveLength(0);
  });
  it("surfaces jobs outside profile shortlist when searching or filtering on the default tab", async () => {
    const { c, id } = await account("fit-search@example.com");
    await c.req("PUT", "/api/v1/profile/preferences", {
      targetRoles: ["Full Stack Engineer"],
      salaryMin: null,
      salaryCurrency: "UZS",
      salaryPeriod: "month",
      locations: [],
      workFormats: [],
      schedules: [],
      dealBreakers: [],
      blockedCompanies: [],
      alertMinScore: 60,
      instantAlerts: false,
      digestHour: 9,
    });
    await db.insert(facts).values({
      userId: id,
      kind: "skill",
      source: "candidate",
      status: "confirmed",
      text: "TypeScript and React",
      data: { name: "TypeScript" },
    });
    const inserted = await db
      .insert(vacancies)
      .values([
        {
          title: "Senior Full Stack Engineer",
          company: "Uzum",
          skills: ["TypeScript", "React"],
          fingerprint: "fs-1",
          searchText: "senior full stack engineer react typescript node",
          discoveryText: "senior full stack engineer react typescript node uzum",
        },
        {
          title: "B2B Sales Manager",
          company: "Superclerk",
          fingerprint: "sales-1",
          searchText: "b2b sales manager cold calling crm superclerk",
          discoveryText: "b2b sales manager cold calling crm superclerk",
        },
        {
          title: "Cybersecurity Analyst",
          company: "SecOps UZ",
          fingerprint: "sec-1",
          searchText: "cybersecurity analyst soc pentest secops",
          discoveryText: "cybersecurity analyst soc pentest secops",
        },
      ])
      .returning();
    await matchUser(id);

    const defaultFeed = await c.req("GET", "/api/v1/feed?tab=new");
    expect(defaultFeed.status).toBe(200);
    expect(defaultFeed.body.items.map((item: any) => item.vacancy.id)).toEqual([inserted[0]!.id]);

    const salesFeed = await c.req("GET", "/api/v1/feed?tab=new&q=Sales");
    expect(salesFeed.status).toBe(200);
    expect(salesFeed.body.items.map((item: any) => item.vacancy.id)).toEqual([inserted[1]!.id]);

    const cyberFeed = await c.req("GET", "/api/v1/feed?tab=new&q=Cybersecurity");
    expect(cyberFeed.status).toBe(200);
    expect(cyberFeed.body.items.map((item: any) => item.vacancy.id)).toEqual([inserted[2]!.id]);
  });
  it("persists plan choices per account and reconciles moved interviews without sending", async () => {
    const a = await account("plan-a@example.com"),
      b = await account("plan-b@example.com");
    const [interview] = await db
      .insert(interviews)
      .values({ userId: a.id, title: "Interview", startsAt: new Date(Date.now() + 3600000) })
      .returning();
    const first = (await a.c.req("GET", "/api/v1/daily-plan")).body.primary[0];
    expect(first.kind).toBe("interview");
    expect(
      (await b.c.req("POST", "/api/v1/daily-plan/choice", { actionKey: first.id, revision: first.revision, choice: "dismiss" })).status,
    ).toBe(409);
    expect(
      (await a.c.req("POST", "/api/v1/daily-plan/choice", { actionKey: first.id, revision: first.revision, choice: "dismiss" })).body
        .primary,
    ).toEqual([]);
    expect(await db.select().from(dailyPlanChoices).where(eq(dailyPlanChoices.userId, a.id))).toHaveLength(1);
    await db
      .update(interviews)
      .set({ startsAt: new Date(Date.now() + 7200000), updatedAt: new Date() })
      .where(eq(interviews.id, interview!.id));
    expect((await a.c.req("GET", "/api/v1/daily-plan")).body.primary).toHaveLength(1);
    expect((await a.c.req("PUT", "/api/v1/daily-plan/settings", { budget: 5, timezone: "Asia/Tashkent" })).body.budget).toBe(5);
    expect((await a.c.req("PUT", "/api/v1/daily-plan/settings", { budget: 7 })).status).toBe(400);
    expect(await db.select().from(aiUsage)).toHaveLength(0);
  });
  it("tracks bounded metrics without query text and respects tracking headers", async () => {
    const { c, id } = await account("metrics@example.com");
    expect((await c.req("POST", "/api/v1/analytics/feature", { type: "setup_started", query: "private search" })).status).toBe(400);
    expect((await c.req("POST", "/api/v1/analytics/feature", { type: "setup_started" }, { dnt: "1" })).body.accepted).toBe(false);
    expect((await c.req("POST", "/api/v1/analytics/feature", { type: "setup_started" })).body.accepted).toBe(true);
    expect(
      await db
        .select()
        .from(users)
        .where(and(eq(users.id, id), eq(users.discoveryReady, false))),
    ).toHaveLength(1);
  });

  it("covers more than 2000 older jobs with identical microsecond cursors", async () => {
    const { c, id } = await account("large-catalogue@example.com");
    await jobs(2003);
    await db.execute(
      sql`update vacancies set first_seen_at = '2026-01-01 00:00:00.123456+00', last_seen_at = '2026-01-01 00:00:00.123456+00'`,
    );
    expect(await matchUser(id)).toBe(2003);
    const stored = await db.select({ id: matches.vacancyId }).from(matches).where(eq(matches.userId, id));
    expect(new Set(stored.map((row) => row.id)).size).toBe(2003);
    const first = await c.req("GET", "/api/v1/feed?tab=explore&limit=50");
    const last = await c.req("GET", "/api/v1/feed?tab=explore&limit=50&offset=2000");
    expect(first.status).toBe(200);
    expect(first.body.total).toBe(2003);
    expect(last.body.items).toHaveLength(3);
    const again = await c.req("GET", "/api/v1/feed?tab=explore&limit=50");
    expect(again.body.items.map((row: any) => row.vacancy.id)).toEqual(first.body.items.map((row: any) => row.vacancy.id));
    expect(await db.select().from(aiUsage)).toHaveLength(0);
  }, 60000);

  it("preserves decisions, old score semantics and account data across enabled/shadow/legacy", async () => {
    const { c, id } = await account("rollout@example.com");
    const [job] = await jobs(1);
    await c.req("POST", "/api/v1/discovery/setup", { targetRole: "Accountant" });
    const legacy = scoreMatch(await buildProfile(id), job!, config.USD_UZS_RATE);
    const initial = (await c.req("GET", "/api/v1/feed?tab=explore")).body.items[0];
    expect(initial.match.assessment).toMatchObject({ eligibility: "eligible" });
    await c.req("POST", `/api/v1/matches/${initial.match.id}/decision`, { decision: "save" });
    for (const mode of ["legacy", "shadow", "enabled"] as const) {
      config.CANDIDATE_ASSESSMENT_MODE = mode;
      const result = await c.req("GET", "/api/v1/feed?tab=saved");
      expect(result.status).toBe(200);
      expect(result.body.items).toHaveLength(1);
      expect(result.body.items[0].match).toMatchObject({ id: initial.match.id, score: legacy.score, decision: "save" });
      if (mode === "enabled") expect(result.body.items[0].match.assessment).not.toBeNull();
      else expect(result.body.items[0].match.assessment).toBeNull();
    }
    await db.update(vacancies).set({ status: "expired" }).where(eq(vacancies.id, job!.id));
    expect((await c.req("GET", "/api/v1/feed?tab=explore")).body.total).toBe(0);
    expect((await c.req("GET", "/api/v1/feed?tab=saved")).body.total).toBe(1);
  });

  it("resumes account drafts and plan settings from a second signed-in client", async () => {
    const { c, id } = await account("second-device@example.com");
    await c.req("PUT", "/api/v1/discovery/draft", { targetRole: "Accountant", location: "Toshkent" });
    await c.req("PUT", "/api/v1/daily-plan/settings", { budget: 30, timezone: "Pacific/Kiritimati" });
    const second = new Client(app);
    expect((await second.req("POST", "/api/v1/auth/login", { email: "second-device@example.com", password: PASSWORD })).status).toBe(200);
    expect((await second.req("GET", "/api/v1/discovery/draft")).body.draft).toEqual({ targetRole: "Accountant", location: "Toshkent" });
    const plan = await second.req("GET", "/api/v1/daily-plan");
    expect(plan.body).toMatchObject({ budget: 30, timezone: "Pacific/Kiritimati" });
    await second.req("POST", "/api/v1/discovery/setup", { targetRole: "Accountant" });
    await c.req("PUT", "/api/v1/discovery/draft", { targetRole: "stale tab" });
    expect((await db.query.users.findFirst({ where: eq(users.id, id) }))?.discoveryDraft).toBeNull();
  });

  it("isolates historical mixed sources and quarantines ambiguous manual ownership", async () => {
    const a = await account("legacy-a@example.com"),
      b = await account("legacy-b@example.com");
    const [manual] = await db.insert(sources).values({ kind: "manual", handle: "legacy-manual" }).returning();
    const [publicSource] = await db.insert(sources).values({ kind: "telegram_channel", handle: "legacy-public" }).returning();
    const make = async (label: string, owners: Array<string | null>, withPublic: boolean) => {
      const [job] = await db.insert(vacancies).values({ title: label, fingerprint: label, searchText: label }).returning();
      for (const [index, owner] of owners.entries()) {
        const [listing] = await db
          .insert(listings)
          .values({ sourceId: manual!.id, externalId: `${label}-${index}`, addedByUserId: owner, rawText: "private source" })
          .returning();
        await db.insert(vacancyListings).values({ vacancyId: job!.id, listingId: listing!.id });
      }
      if (withPublic) {
        const [listing] = await db
          .insert(listings)
          .values({ sourceId: publicSource!.id, externalId: label, rawText: "public source" })
          .returning();
        await db.insert(vacancyListings).values({ vacancyId: job!.id, listingId: listing!.id });
      }
      return job!.id;
    };
    const one = await make("single manual owner plus public", [a.id], true);
    const several = await make("two historical owners", [a.id, b.id], false);
    const unknown = await make("unattributed manual plus public", [null], true);
    const migration = readFileSync(new URL("../src/db/migrations/0017_discovery_index.sql", import.meta.url), "utf8");
    await db.execute(sql.raw(migration.slice(migration.indexOf("UPDATE vacancies"))));
    expect((await a.c.req("GET", `/api/v1/vacancies/${one}`)).status).toBe(200);
    expect((await b.c.req("GET", `/api/v1/vacancies/${one}`)).status).toBe(404);
    for (const id of [several, unknown])
      for (const client of [a.c, b.c]) expect((await client.req("GET", `/api/v1/vacancies/${id}`)).status).toBe(404);
  });

  it("fresh public collection never merges into historical private contributions", async () => {
    const a = await account("legacy-dedup-a@example.com"),
      b = await account("legacy-dedup-b@example.com");
    const [legacyId] = await addVacancy(EMAIL_VACANCY, "legacy-before-private");
    const [source] = await db.insert(sources).values({ kind: "manual", handle: "legacy-dedup" }).returning();
    const [listing] = await db
      .insert(listings)
      .values({ sourceId: source!.id, externalId: "private-note", addedByUserId: a.id, rawText: "private source" })
      .returning();
    await db.insert(vacancyListings).values({ vacancyId: legacyId!, listingId: listing!.id });
    const [freshId] = await addVacancy(EMAIL_VACANCY, "fresh-public-copy");
    expect(freshId).not.toBe(legacyId);
    expect((await b.c.req("GET", `/api/v1/vacancies/${legacyId}`)).status).toBe(404);
    expect((await b.c.req("GET", `/api/v1/vacancies/${freshId}`)).status).toBe(200);
  });
});
