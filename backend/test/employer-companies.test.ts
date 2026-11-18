import { and, eq, sql } from "drizzle-orm";
import type { Update } from "grammy/types";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// A bot token for the `/start hire` case. No request leaves the process: every Bot API call is answered below.
vi.hoisted(() => {
  process.env.TELEGRAM_BOT_TOKEN = "123456:test-token";
  process.env.TELEGRAM_BOT_USERNAME = "ish_test_bot";
});

import { createBot } from "../src/bot/bot.js";
import { config } from "../src/config.js";
import { db, sqlClient } from "../src/db/client.js";
import { companies, companyInvites, companyMembers, events, matches, users } from "../src/db/schema.js";
import type { App } from "../src/http/server.js";
import { stopQueue } from "../src/jobs/queue.js";
import { companiesBlockingDeletion, deleteAccountWithCompanies } from "../src/modules/employers/service.js";
import { matchVacancy } from "../src/modules/matching/service.js";
import { candidateWithMatch, PASSWORD, signedIn } from "./fixtures.js";
import { Client, newApp, resetDb } from "./helpers.js";

let app: App;
beforeAll(async () => {
  app = await newApp();
});
beforeEach(async () => {
  config.EMPLOYER_SIDE = "on";
  await resetDb();
});
afterAll(async () => {
  config.EMPLOYER_SIDE = "off";
  await app.close();
  await stopQueue();
  await sqlClient.end();
});

const E = "/api/v1/employer";

async function owner(email = "owner@example.com", name = "Oila Market") {
  const client = await signedIn(app, email);
  const r = await client.req("POST", `${E}/companies`, { name, kind: "company", city: "toshkent" });
  expect(r.status).toBe(201);
  return { client, company: r.body.company as { id: string; name: string; city: string } };
}

async function userId(email: string): Promise<string> {
  return (await db.query.users.findFirst({ where: eq(users.email, email) }))!.id;
}

async function invite(client: Client, companyId: string, role: "owner" | "recruiter" = "recruiter") {
  const r = await client.req("POST", `${E}/companies/${companyId}/invites`, { role });
  expect(r.status).toBe(201);
  const url = new URL(r.body.url);
  expect(url.pathname).toBe("/employer/join");
  return url.searchParams.get("code")!;
}

async function joined(email: string, client: Client, companyId: string, role: "owner" | "recruiter" = "recruiter") {
  const code = await invite(client, companyId, role);
  const member = await signedIn(app, email);
  const r = await member.req("POST", `${E}/invites/accept`, { code });
  expect(r.status).toBe(200);
  return member;
}

describe("EMPLOYER_SIDE=off", () => {
  it("hides every employer route, field and setting, signed in or not", async () => {
    const { client, company } = await owner();
    config.EMPLOYER_SIDE = "off";
    const id = company.id;
    const uid = await userId("owner@example.com");
    const routes: Array<["GET" | "POST" | "PATCH" | "DELETE" | "PUT", string, unknown?]> = [
      ["GET", `${E}/companies`],
      ["POST", `${E}/companies`, { name: "Second", kind: "company" }],
      ["GET", `${E}/companies/${id}`],
      ["PATCH", `${E}/companies/${id}`, { about: "x" }],
      ["GET", `${E}/companies/${id}/members`],
      ["DELETE", `${E}/companies/${id}/members/${uid}`],
      ["PATCH", `${E}/companies/${id}/members/${uid}`, { role: "owner" }],
      ["POST", `${E}/companies/${id}/invites`, { role: "recruiter" }],
      ["POST", `${E}/invites/accept`, { code: "a".repeat(32) }],
      ["PUT", `${E}/workspace`, { workspace: "employer" }],
    ];
    const anonymous = new Client(app);
    for (const [method, url, body] of routes) {
      for (const c of [client, anonymous]) {
        const r = await c.req(method, url, body);
        expect(r.status, `${method} ${url}`).toBe(404);
        expect(r.body.error).toEqual({ code: "not_found", message: "Route not found" });
      }
    }
    const cfg = await anonymous.req("GET", "/api/v1/auth/config");
    expect(cfg.body.employerEnabled).toBe(false);
    const me = await client.req("GET", "/api/v1/auth/me");
    expect(me.body.user.homeWorkspace).toBe("candidate");
    expect(me.body.user.companies).toEqual([]);
    // Nothing was changed by the refused requests.
    expect(await db.select().from(companies)).toHaveLength(1);
  });
});

describe("companies", () => {
  it("creates, edits and lists a company and makes hiring the home workspace", async () => {
    expect((await new Client(app).req("GET", "/api/v1/auth/config")).body.employerEnabled).toBe(true);
    const { client, company } = await owner();
    expect(company).toMatchObject({ name: "Oila Market", city: "Tashkent", role: "owner", verification: "unverified", suspended: false });

    const edit = await client.req("PATCH", `${E}/companies/${company.id}`, {
      name: "  Oila Market LLC ",
      kind: "agency",
      industry: "Retail",
      size: "11-50",
      about: "Grocery chain in Tashkent.",
      website: "https://oila.uz",
      telegram: "https://t.me/oila_hr",
      phone: "90 123 45 67",
    });
    expect(edit.status).toBe(200);
    expect(edit.body.company).toMatchObject({
      name: "Oila Market LLC",
      kind: "agency",
      size: "11-50",
      website: "https://oila.uz",
      telegram: "@oila_hr",
      phone: "+998901234567",
    });
    const cleared = await client.req("PATCH", `${E}/companies/${company.id}`, { website: "", about: null });
    expect(cleared.body.company).toMatchObject({ website: null, about: null, industry: "Retail" });

    const list = await client.req("GET", `${E}/companies`);
    expect(list.body.items).toEqual([
      { id: company.id, name: "Oila Market LLC", role: "owner", verification: "unverified", suspended: false },
    ]);
    const me = await client.req("GET", "/api/v1/auth/me");
    expect(me.body.user.homeWorkspace).toBe("employer");
    expect(me.body.user.companies).toEqual(list.body.items);
    // New fields on the user object are part of its documented shape.
    expect(Object.keys(me.body.user).sort()).toEqual(
      [
        "avatarUrl",
        "companies",
        "createdAt",
        "discoveryReady",
        "displayName",
        "email",
        "google",
        "hasPassword",
        "homeWorkspace",
        "id",
        "locale",
        "onboardingStep",
        "paused",
        "phone",
        "role",
        "telegram",
      ].sort(),
    );

    const history = await db.select().from(events).where(eq(events.entityId, company.id));
    expect(history.map((e) => [e.type, e.actor])).toEqual(
      expect.arrayContaining([
        ["company.created", "employer"],
        ["company.updated", "employer"],
      ]),
    );
    expect(JSON.stringify(history.map((e) => e.data))).not.toMatch(/oila|\+998|Grocery/i);
  });

  it("refuses unsafe or malformed profile values", async () => {
    const { client, company } = await owner();
    for (const body of [
      { website: "http://oila.uz" },
      { website: "https://user:pw@oila.uz" },
      { website: "javascript:alert(1)" },
      { telegram: "not a handle!" },
      { phone: "12345" },
      { name: "x" },
      { about: "a".repeat(1001) },
      { size: "huge" },
    ]) {
      const r = await client.req("PATCH", `${E}/companies/${company.id}`, body);
      expect(r.status, JSON.stringify(body)).toBe(400);
      expect(r.body.error.code).toBe("invalid_request");
    }
  });

  it("limits companies per account", async () => {
    const { client } = await owner();
    for (const name of ["Second", "Third"])
      expect((await client.req("POST", `${E}/companies`, { name, kind: "company" })).status).toBe(201);
    const fourth = await client.req("POST", `${E}/companies`, { name: "Fourth", kind: "individual" });
    expect(fourth.status).toBe(409);
    expect(fourth.body.error.code).toBe("company_limit");
  });

  it("limits companies created per day, even after deleting them", async () => {
    const client = await signedIn(app, "busy@example.com");
    for (let i = 0; i < 5; i++) {
      const r = await client.req("POST", `${E}/companies`, { name: `Company ${i}`, kind: "company" });
      expect(r.status).toBe(201);
      await db.delete(companies).where(eq(companies.id, r.body.company.id));
    }
    const sixth = await client.req("POST", `${E}/companies`, { name: "Company 6", kind: "company" });
    expect(sixth.status).toBe(429);
  });

  it("answers 404 to non-members on every company route", async () => {
    const { company } = await owner();
    const stranger = await signedIn(app, "stranger@example.com");
    const strangerId = await userId("stranger@example.com");
    const ownerId = await userId("owner@example.com");
    const id = company.id;
    const routes: Array<["GET" | "POST" | "PATCH" | "DELETE", string, unknown?]> = [
      ["GET", `${E}/companies/${id}`],
      ["PATCH", `${E}/companies/${id}`, { about: "Mine now" }],
      ["GET", `${E}/companies/${id}/members`],
      ["DELETE", `${E}/companies/${id}/members/${ownerId}`],
      ["DELETE", `${E}/companies/${id}/members/${strangerId}`],
      ["PATCH", `${E}/companies/${id}/members/${strangerId}`, { role: "owner" }],
      ["POST", `${E}/companies/${id}/invites`, { role: "owner" }],
    ];
    const missing = "00000000-0000-4000-8000-000000000000";
    for (const [method, url, body] of routes) {
      const r = await stranger.req(method, url, body);
      expect(r.status, `${method} ${url}`).toBe(404);
      const unknown = await stranger.req(method, url.replace(id, missing), body);
      // Someone else's company and a company that does not exist look the same.
      expect(unknown.body.error).toEqual(r.body.error);
    }
    expect((await stranger.req("GET", `${E}/companies`)).body.items).toEqual([]);
    expect(await db.select().from(companyMembers).where(eq(companyMembers.userId, strangerId))).toHaveLength(0);
    expect((await db.query.companies.findFirst({ where: eq(companies.id, id) }))!.about).toBeNull();
  });

  it("needs a signed-in user and the CSRF header for every write", async () => {
    const { client, company } = await owner();
    const anonymous = await new Client(app).req("GET", `${E}/companies`);
    expect(anonymous.status).toBe(401);
    const writes: Array<["POST" | "PATCH" | "DELETE" | "PUT", string, unknown?]> = [
      ["POST", `${E}/companies`, { name: "Second", kind: "company" }],
      ["PATCH", `${E}/companies/${company.id}`, { about: "x" }],
      ["DELETE", `${E}/companies/${company.id}/members/${await userId("owner@example.com")}`],
      ["PATCH", `${E}/companies/${company.id}/members/${await userId("owner@example.com")}`, { role: "recruiter" }],
      ["POST", `${E}/companies/${company.id}/invites`, { role: "recruiter" }],
      ["POST", `${E}/invites/accept`, { code: "a".repeat(32) }],
      ["PUT", `${E}/workspace`, { workspace: "candidate" }],
    ];
    for (const [method, url, body] of writes) {
      const r = await client.req(method, url, body, { "x-requested-with": "" });
      expect(r.status, `${method} ${url}`).toBe(403);
      expect(r.body.error.code).toBe("csrf");
    }
    expect(await db.select().from(companyInvites)).toHaveLength(0);
  });

  it("blocks every change to a suspended company", async () => {
    const { client, company } = await owner();
    const recruiter = await joined("rec@example.com", client, company.id);
    await db.update(companies).set({ suspendedAt: new Date(), suspendedReason: "scam_reports" }).where(eq(companies.id, company.id));
    const recruiterId = await userId("rec@example.com");
    for (const [method, url, body] of [
      ["PATCH", `${E}/companies/${company.id}`, { about: "x" }],
      ["POST", `${E}/companies/${company.id}/invites`, { role: "recruiter" }],
      ["PATCH", `${E}/companies/${company.id}/members/${recruiterId}`, { role: "owner" }],
      ["DELETE", `${E}/companies/${company.id}/members/${recruiterId}`],
    ] as const) {
      const r = await client.req(method, url, body);
      expect(r.status, `${method} ${url}`).toBe(403);
      expect(r.body.error.code).toBe("company_suspended");
    }
    expect((await client.req("GET", `${E}/companies/${company.id}`)).body.company.suspended).toBe(true);
    // A member can still leave.
    expect((await recruiter.req("DELETE", `${E}/companies/${company.id}/members/${recruiterId}`)).status).toBe(204);
  });
});

describe("team", () => {
  it("lets a colleague join once as recruiter, with names and roles only", async () => {
    const { client, company } = await owner();
    const code = await invite(client, company.id);
    const colleague = await signedIn(app, "colleague@example.com");
    const accepted = await colleague.req("POST", `${E}/invites/accept`, { code });
    expect(accepted.status).toBe(200);
    expect(accepted.body.company).toMatchObject({ id: company.id, role: "recruiter" });
    expect((await colleague.req("GET", "/api/v1/auth/me")).body.user).toMatchObject({
      homeWorkspace: "employer",
      companies: [{ id: company.id, role: "recruiter" }],
    });

    const members = await colleague.req("GET", `${E}/companies/${company.id}/members`);
    expect(members.status).toBe(200);
    expect(members.body.items.map((m: { role: string }) => m.role)).toEqual(["owner", "recruiter"]);
    for (const m of members.body.items) expect(Object.keys(m).sort()).toEqual(["displayName", "joinedAt", "role", "userId"]);
    expect(JSON.stringify(members.body)).not.toMatch(/@example\.com|telegram|phone/i);

    // Single use: neither the colleague again nor anyone else can use it.
    const third = await signedIn(app, "third@example.com");
    const reuse = await third.req("POST", `${E}/invites/accept`, { code });
    expect(reuse.status).toBe(400);
    expect(reuse.body.error.code).toBe("invalid_code");

    const added = await db
      .select()
      .from(events)
      .where(and(eq(events.type, "company.member_added"), eq(events.entityId, company.id)));
    expect(added).toHaveLength(1);
    expect(added[0]!.actor).toBe("employer");
  });

  it("gives the same answer for wrong, used and expired codes", async () => {
    const { client, company } = await owner();
    const expired = await invite(client, company.id);
    await db.update(companyInvites).set({ expiresAt: new Date(Date.now() - 1000) });
    const member = await signedIn(app, "late@example.com");
    const answers = [];
    for (const code of [expired, "x".repeat(32), "bad code"])
      answers.push((await member.req("POST", `${E}/invites/accept`, { code })).body.error);
    expect(answers[0]).toEqual(answers[1]);
    expect(answers[0]).toEqual(answers[2]);
    expect(answers[0].code).toBe("invalid_code");
    expect(await db.select().from(companyMembers)).toHaveLength(1);
  });

  it("keeps the code when an existing member opens it", async () => {
    const { client, company } = await owner();
    const code = await invite(client, company.id);
    const again = await client.req("POST", `${E}/invites/accept`, { code });
    expect(again.status).toBe(200);
    expect(again.body.company.role).toBe("owner");
    const colleague = await signedIn(app, "colleague@example.com");
    expect((await colleague.req("POST", `${E}/invites/accept`, { code })).status).toBe(200);
  });

  it("stops a former owner's unused links from letting anyone in", async () => {
    const { client, company } = await owner();
    const second = await joined("second@example.com", client, company.id, "owner");
    const secondId = await userId("second@example.com");
    const ownerLink = await invite(second, company.id, "owner");
    const recruiterLink = await invite(second, company.id);
    // Demoted: their links stop working.
    expect((await client.req("PATCH", `${E}/companies/${company.id}/members/${secondId}`, { role: "recruiter" })).status).toBe(200);
    const outsider = await signedIn(app, "outsider@example.com");
    expect((await outsider.req("POST", `${E}/invites/accept`, { code: recruiterLink })).body.error.code).toBe("invalid_code");

    // Removed: they cannot come back as owner through a link they made earlier.
    const third = await joined("third@example.com", client, company.id, "owner");
    const thirdId = await userId("third@example.com");
    const backdoor = await invite(third, company.id, "owner");
    expect((await client.req("DELETE", `${E}/companies/${company.id}/members/${thirdId}`)).status).toBe(204);
    const back = await third.req("POST", `${E}/invites/accept`, { code: backdoor });
    expect(back.status).toBe(400);
    expect(back.body.error.code).toBe("invalid_code");
    // The demoted owner's own owner link was revoked too, so it cannot restore their role.
    expect((await second.req("POST", `${E}/invites/accept`, { code: ownerLink })).body.error.code).toBe("invalid_code");
    const roles = await db.select({ userId: companyMembers.userId, role: companyMembers.role }).from(companyMembers);
    expect(roles.find((r) => r.userId === thirdId)).toBeUndefined();
    expect(roles.filter((r) => r.role === "owner")).toHaveLength(1);
  });

  it("limits unused invites per company", async () => {
    const { client, company } = await owner();
    for (let i = 0; i < 10; i++) await invite(client, company.id);
    const r = await client.req("POST", `${E}/companies/${company.id}/invites`, { role: "recruiter" });
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe("invite_limit");
  });

  it("does not let a recruiter edit the profile, invite or manage the team", async () => {
    const { client, company } = await owner();
    const recruiter = await joined("rec@example.com", client, company.id);
    const ownerId = await userId("owner@example.com");
    const recruiterId = await userId("rec@example.com");
    for (const [method, url, body] of [
      ["PATCH", `${E}/companies/${company.id}`, { about: "Recruiter text" }],
      ["POST", `${E}/companies/${company.id}/invites`, { role: "owner" }],
      ["PATCH", `${E}/companies/${company.id}/members/${recruiterId}`, { role: "owner" }],
      ["DELETE", `${E}/companies/${company.id}/members/${ownerId}`],
    ] as const) {
      const r = await recruiter.req(method, url, body);
      expect(r.status, `${method} ${url}`).toBe(403);
      expect(r.body.error.code).toBe("owner_only");
    }
    expect((await recruiter.req("GET", `${E}/companies/${company.id}`)).status).toBe(200);
  });

  it("always keeps an owner", async () => {
    const { client, company } = await owner();
    const ownerId = await userId("owner@example.com");
    const leave = await client.req("DELETE", `${E}/companies/${company.id}/members/${ownerId}`);
    expect(leave.status).toBe(409);
    expect(leave.body.error.code).toBe("last_owner");
    const demote = await client.req("PATCH", `${E}/companies/${company.id}/members/${ownerId}`, { role: "recruiter" });
    expect(demote.status).toBe(409);

    await joined("rec@example.com", client, company.id);
    const recruiterId = await userId("rec@example.com");
    const promote = await client.req("PATCH", `${E}/companies/${company.id}/members/${recruiterId}`, { role: "owner" });
    expect(promote.status).toBe(200);
    expect(promote.body.items.every((m: { role: string }) => m.role === "owner")).toBe(true);
    expect((await client.req("DELETE", `${E}/companies/${company.id}/members/${ownerId}`)).status).toBe(204);
    expect((await client.req("GET", `${E}/companies/${company.id}`)).status).toBe(404);
    expect((await client.req("GET", `${E}/companies`)).body.items).toEqual([]);
  });

  it("lets an owner remove a recruiter and a recruiter leave", async () => {
    const { client, company } = await owner();
    await joined("a@example.com", client, company.id);
    const b = await joined("b@example.com", client, company.id);
    expect((await client.req("DELETE", `${E}/companies/${company.id}/members/${await userId("a@example.com")}`)).status).toBe(204);
    expect((await b.req("DELETE", `${E}/companies/${company.id}/members/${await userId("b@example.com")}`)).status).toBe(204);
    expect(await db.select().from(companyMembers)).toHaveLength(1);
  });
});

describe("workspaces and the account", () => {
  it("switches the home workspace both ways", async () => {
    const { client } = await owner();
    expect((await client.req("PUT", `${E}/workspace`, { workspace: "candidate" })).body.workspace).toBe("candidate");
    expect((await client.req("GET", "/api/v1/auth/me")).body.user.homeWorkspace).toBe("candidate");
    await client.req("PUT", `${E}/workspace`, { workspace: "employer" });
    expect((await client.req("GET", "/api/v1/auth/me")).body.user.homeWorkspace).toBe("employer");
  });

  it("never matches or alerts an account that only hires", async () => {
    const employer = await signedIn(app, "hr@example.com");
    expect((await employer.req("POST", `${E}/companies`, { name: "Hire Co", kind: "company" })).status).toBe(201);
    const { userId: candidateId, vacancyId } = await candidateWithMatch(app);
    const employerId = await userId("hr@example.com");
    // Matching a vacancy runs over every active candidate; the hiring-only account is not one of them.
    const { alerts, autopilot } = await matchVacancy(vacancyId);
    expect([...alerts, ...autopilot]).not.toContain(employerId);
    expect(await db.select().from(matches).where(eq(matches.userId, candidateId))).not.toHaveLength(0);
    expect(await db.select().from(matches).where(eq(matches.userId, employerId))).toHaveLength(0);
  });

  it("exports the caller's companies and roles", async () => {
    const { client, company } = await owner();
    const r = await client.req("GET", "/api/v1/auth/me/export");
    expect(r.status).toBe(200);
    expect(r.body.companies).toEqual([expect.objectContaining({ id: company.id, name: "Oila Market", role: "owner" })]);
  });

  it("deletes a company with its only member", async () => {
    const { client, company } = await owner();
    const r = await client.req("DELETE", "/api/v1/auth/me", { confirm: "DELETE", password: PASSWORD });
    expect(r.status).toBe(204);
    expect(await db.select().from(companies).where(eq(companies.id, company.id))).toHaveLength(0);
  });

  it("re-checks under the company lock, so a colleague joining during deletion is never deleted with the company", async () => {
    const { company } = await owner();
    const ownerId = await userId("owner@example.com");
    await signedIn(app, "late@example.com");
    const lateId = await userId("late@example.com");
    // Before deletion starts, the owner is the only member, so the early check would delete the company.
    expect(await companiesBlockingDeletion(ownerId)).toEqual({ blocked: [], soleMember: [company.id] });

    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    let locked!: () => void;
    const lockTaken = new Promise<void>((resolve) => (locked = resolve));
    // A join in progress: it holds the company lock while it adds the member.
    const joining = db.transaction(async (tx) => {
      await tx.execute(sql`select id from companies where id = ${company.id} for update`);
      locked();
      await gate;
      await tx.insert(companyMembers).values({ companyId: company.id, userId: lateId, role: "recruiter" });
    });
    await lockTaken;
    const deleting = deleteAccountWithCompanies(ownerId).then(
      () => "deleted",
      (err: { code?: string }) => err.code,
    );
    await new Promise((resolve) => setTimeout(resolve, 200));
    release();
    await joining;
    expect(await deleting).toBe("company_owner");
    expect(await db.select().from(companies).where(eq(companies.id, company.id))).toHaveLength(1);
    expect(await db.select().from(users).where(eq(users.id, ownerId))).toHaveLength(1);
  });

  it("refuses to delete the only owner of a company with other members", async () => {
    const { client, company } = await owner();
    const recruiter = await joined("rec@example.com", client, company.id);
    const refused = await client.req("DELETE", "/api/v1/auth/me", { confirm: "DELETE", password: PASSWORD });
    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe("company_owner");
    expect(await db.select().from(users).where(eq(users.email, "owner@example.com"))).toHaveLength(1);

    // A recruiter leaving by deleting their account does not touch the company.
    expect((await recruiter.req("DELETE", "/api/v1/auth/me", { confirm: "DELETE", password: PASSWORD })).status).toBe(204);
    expect(await db.select().from(companies)).toHaveLength(1);

    await joined("next@example.com", client, company.id, "owner");
    expect((await client.req("DELETE", "/api/v1/auth/me", { confirm: "DELETE", password: PASSWORD })).status).toBe(204);
    expect(await db.select().from(companies)).toHaveLength(1);
    expect(await db.select().from(companyMembers)).toHaveLength(1);
  });
});

describe("bot", () => {
  const from = { id: 880001, is_bot: false, first_name: "Hr", language_code: "en" };
  const start = (text: string): Update => ({
    update_id: Math.floor(Math.random() * 1e9),
    message: {
      message_id: 1,
      date: Math.floor(Date.now() / 1000),
      chat: { id: from.id, type: "private", first_name: "Hr" },
      from,
      text,
      entities: [{ type: "bot_command", offset: 0, length: 6 }],
    },
  });

  function testBot() {
    const sent: Array<Record<string, unknown>> = [];
    const bot = createBot();
    bot.botInfo = {
      id: 123456,
      is_bot: true,
      first_name: "ISH",
      username: "ish_test_bot",
      can_join_groups: false,
      can_read_all_group_messages: false,
      supports_inline_queries: false,
      can_connect_to_business: false,
      has_main_web_app: false,
    } as typeof bot.botInfo;
    bot.api.config.use(async (_prev, method, payload) => {
      if (method === "sendMessage") sent.push(payload as Record<string, unknown>);
      return { ok: true, result: { message_id: 1, date: 0, chat: { id: 1, type: "private" } } } as never;
    });
    return { bot, sent };
  }

  it("answers /start hire with the hiring workspace link, and only while the flag is on", async () => {
    const { bot, sent } = testBot();
    await bot.handleUpdate(start("/start hire"));
    expect(sent).toHaveLength(1);
    expect(String(sent[0]!.text)).toMatch(/^Hiring\?/);
    expect(String(sent[0]!.text)).toContain("/employer/start");

    config.EMPLOYER_SIDE = "off";
    await bot.handleUpdate(start("/start hire"));
    expect(String(sent[1]!.text)).not.toContain("/employer/start");

    // The admins-only preview: a plain start for everyone but an admin account.
    config.EMPLOYER_SIDE = "admins";
    await bot.handleUpdate(start("/start hire"));
    expect(String(sent[2]!.text)).not.toContain("/employer/start");
    await db.update(users).set({ role: "admin" }).where(eq(users.telegramId, from.id));
    await bot.handleUpdate(start("/start hire"));
    expect(String(sent[3]!.text)).toMatch(/^Hiring\?/);
  });
});
