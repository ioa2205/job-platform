/** Admin · Employers (EMPLOYER_ADMIN_PLAN.md M2): verification requests and decisions, suspension, alerts and audit. */
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { config } from "../src/config.js";
import { missingTranslations } from "../src/i18n.js";
import { db, sqlClient } from "../src/db/client.js";
import { companies, events, notifications, users } from "../src/db/schema.js";
import type { App } from "../src/http/server.js";
import { stopQueue } from "../src/jobs/queue.js";
import { sanitizeAuditDetails } from "../src/modules/admin/audit.js";
import { notifyAdminsOfReview } from "../src/modules/admin/review-alerts.js";
import { bypassesPause, notify, registerDeliveryChannel, type DeliveryChannel } from "../src/modules/notifications/service.js";
import { renderText, telegramChannel } from "../src/modules/notifications/telegram-channel.js";
import { ESSENTIAL_KINDS, WORKSPACE_KINDS, type Notification } from "../src/modules/notifications/types.js";
import { Client, newApp, resetDb } from "./helpers.js";

/** Stands in for Telegram: records what would be sent and renders it, so the message text is checked too. */
const delivered: Array<{ userId: string; notification: Notification; text: string | null; button: string | null }> = [];
const fakeTelegram: DeliveryChannel = {
  name: "telegram",
  async deliver(user, notification) {
    const rendered = renderText("en", notification);
    const button = rendered?.keyboard?.inline_keyboard[0]?.[0];
    delivered.push({
      userId: user.id,
      notification,
      text: rendered?.text ?? null,
      button: button && "url" in button ? button.url : null,
    });
    return true;
  },
};

let app: App;
const savedWebUrl = config.WEB_APP_URL;
beforeAll(async () => {
  app = await newApp();
  registerDeliveryChannel(fakeTelegram);
  // Telegram buttons are only added for a public https web app.
  config.WEB_APP_URL = "https://app.example.uz";
});
beforeEach(async () => {
  config.EMPLOYER_SIDE = "on";
  delivered.length = 0;
  await resetDb();
});
afterAll(async () => {
  config.EMPLOYER_SIDE = "off";
  config.WEB_APP_URL = savedWebUrl;
  registerDeliveryChannel(telegramChannel);
  await app.close();
  await stopQueue();
  await sqlClient.end();
});

const E = "/api/v1/employer";
const A = "/api/v1/admin";
const REQUEST = { legalName: "Oila Market MChJ", stir: "301 234 567", proof: "Call the office number on oilamarket.uz" };

async function account(role: "admin" | "candidate" = "candidate", phone: string | null = null) {
  const client = new Client(app);
  const email = `${randomUUID()}@example.com`;
  const res = await client.req("POST", "/api/v1/auth/register", { email, password: "Admin-employers-test-42!", locale: "en" });
  expect(res.status).toBe(201);
  const [user] = await db.update(users).set({ role, phone }).where(eq(users.email, email)).returning();
  return { client, user: user! };
}

let phoneSeq = 0;
async function ownerWithCompany(name = "Oila Market") {
  // Phone numbers are unique per account.
  const owner = await account("candidate", `+9989012345${String(10 + phoneSeq++).padStart(2, "0")}`);
  const r = await owner.client.req("POST", `${E}/companies`, { name, kind: "company", city: "toshkent" });
  expect(r.status).toBe(201);
  return { ...owner, companyId: r.body.company.id as string };
}

async function requested(name = "Oila Market", stir = REQUEST.stir) {
  const owner = await ownerWithCompany(name);
  const r = await owner.client.req("POST", `${E}/companies/${owner.companyId}/verification`, { ...REQUEST, stir });
  expect(r.status).toBe(200);
  return owner;
}

async function auditRows(admin: Client) {
  const r = await admin.req("GET", `${A}/audit`);
  expect(r.status).toBe(200);
  return r.body.items as Array<{ type: string; entityId: string | null; details: Record<string, unknown> }>;
}

describe("verification request (employer)", () => {
  it("stores the request, sets pending and refuses a second one while pending", async () => {
    const { client, companyId } = await ownerWithCompany();
    const r = await client.req("POST", `${E}/companies/${companyId}/verification`, REQUEST);
    expect(r.status).toBe(200);
    expect(r.body.company.verification).toBe("pending");
    expect(r.body.company.verificationRequest).toMatchObject({ legalName: REQUEST.legalName, stir: "301234567", proof: REQUEST.proof });
    expect(r.body.company.verificationRequest).not.toHaveProperty("requestedBy");
    const row = await db.query.companies.findFirst({ where: eq(companies.id, companyId) });
    expect(row).toMatchObject({ legalName: REQUEST.legalName, stir: "301234567", verification: "pending" });

    const again = await client.req("POST", `${E}/companies/${companyId}/verification`, REQUEST);
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe("invalid_transition");
  });

  it("validates the STIR and the text, and requires the CSRF header", async () => {
    const { client, companyId } = await ownerWithCompany();
    for (const stir of ["12345678", "1234567890", "30123456a", ""]) {
      const r = await client.req("POST", `${E}/companies/${companyId}/verification`, { ...REQUEST, stir });
      expect(r.status, stir).toBe(400);
    }
    expect((await client.req("POST", `${E}/companies/${companyId}/verification`, { ...REQUEST, proof: "" })).status).toBe(400);
    expect((await client.req("POST", `${E}/companies/${companyId}/verification`, { ...REQUEST, proof: "x".repeat(501) })).status).toBe(400);
    const csrf = await client.req("POST", `${E}/companies/${companyId}/verification`, REQUEST, { "x-requested-with": "" });
    expect(csrf.status).toBe(403);
  });

  it("is for owners of an active company only, and is hidden while EMPLOYER_SIDE is off", async () => {
    const { client, companyId } = await ownerWithCompany();
    const stranger = await account();
    expect((await stranger.client.req("POST", `${E}/companies/${companyId}/verification`, REQUEST)).status).toBe(404);

    const invite = await client.req("POST", `${E}/companies/${companyId}/invites`, { role: "recruiter" });
    const code = new URL(invite.body.url).searchParams.get("code");
    const recruiter = await account();
    expect((await recruiter.client.req("POST", `${E}/invites/accept`, { code })).status).toBe(200);
    const notOwner = await recruiter.client.req("POST", `${E}/companies/${companyId}/verification`, REQUEST);
    expect(notOwner.status).toBe(403);
    expect(notOwner.body.error.code).toBe("owner_only");

    await db.update(companies).set({ suspendedAt: new Date(), suspendedReason: "fraud" }).where(eq(companies.id, companyId));
    const suspended = await client.req("POST", `${E}/companies/${companyId}/verification`, REQUEST);
    expect(suspended.status).toBe(403);
    expect(suspended.body.error.code).toBe("company_suspended");

    config.EMPLOYER_SIDE = "off";
    expect((await client.req("POST", `${E}/companies/${companyId}/verification`, REQUEST)).status).toBe(404);
  });

  it("allows at most three requests per company in 30 days", async () => {
    const { client, companyId } = await ownerWithCompany();
    const admin = await account("admin");
    for (let i = 0; i < 3; i++) {
      expect((await client.req("POST", `${E}/companies/${companyId}/verification`, REQUEST)).status).toBe(200);
      const refuse = await admin.client.req("POST", `${A}/companies/${companyId}/verification`, {
        decision: "rejected",
        reason: "details_mismatch",
      });
      expect(refuse.status).toBe(200);
    }
    const fourth = await client.req("POST", `${E}/companies/${companyId}/verification`, REQUEST);
    expect(fourth.status).toBe(429);
    expect(fourth.body.error.code).toBe("rate_limited");
    // Requests older than 30 days no longer count.
    await db
      .update(events)
      .set({ createdAt: new Date(Date.now() - 31 * 86_400_000) })
      .where(and(eq(events.type, "company.verification_requested"), eq(events.entityId, companyId)));
    expect((await client.req("POST", `${E}/companies/${companyId}/verification`, REQUEST)).status).toBe(200);
  });
});

describe("admin access", () => {
  it("refuses candidate and employer accounts and anonymous requests on every admin employer route", async () => {
    const { client: employer, companyId } = await requested();
    const candidate = await account();
    const routes: Array<["GET" | "POST", string, unknown?]> = [
      ["GET", `${A}/companies`],
      ["GET", `${A}/companies/${companyId}`],
      ["POST", `${A}/companies/${companyId}/verification`, { decision: "verified" }],
      ["POST", `${A}/companies/${companyId}/suspension`, { suspended: true, reason: "fraud" }],
    ];
    for (const [method, url, body] of routes) {
      expect((await employer.req(method, url, body)).status, `${method} ${url}`).toBe(403);
      expect((await candidate.client.req(method, url, body)).status, `${method} ${url}`).toBe(403);
      expect((await new Client(app).req(method, url, body)).status, `${method} ${url}`).toBe(401);
    }
    const row = await db.query.companies.findFirst({ where: eq(companies.id, companyId) });
    expect(row).toMatchObject({ verification: "pending", suspendedAt: null });
  });

  it("works whatever EMPLOYER_SIDE says", async () => {
    await requested();
    const admin = await account("admin");
    config.EMPLOYER_SIDE = "off";
    const r = await admin.client.req("GET", `${A}/companies`);
    expect(r.status).toBe(200);
    expect(r.body.items).toHaveLength(1);
  });
});

describe("request → decision", () => {
  it("alerts admins in the app and in Telegram, approves, and tells every owner", async () => {
    const admin = await account("admin");
    const { client, companyId, user: owner } = await requested();

    const alert = delivered.find((d) => d.userId === admin.user.id);
    expect(alert?.notification).toEqual({ kind: "admin_review_needed", queue: "company" });
    expect(alert?.text).toBe("A new company is waiting for verification.");
    expect(alert?.button).toBe("https://app.example.uz/admin?tab=employers");
    expect(delivered.some((d) => d.userId === owner.id && d.notification.kind === "admin_review_needed")).toBe(false);

    const queue = await admin.client.req("GET", `${A}/companies?verification=pending`);
    expect(queue.body.total).toBe(1);
    expect(queue.body.items[0]).toMatchObject({
      id: companyId,
      verification: "pending",
      duplicateStir: false,
      membersCount: 1,
      livePostings: 0,
      request: { legalName: REQUEST.legalName, stir: "301234567", proof: REQUEST.proof },
    });

    const approve = await admin.client.req("POST", `${A}/companies/${companyId}/verification`, {
      decision: "verified",
      note: "Called the office",
    });
    expect(approve.status).toBe(200);
    expect(approve.body.company.verification).toBe("verified");

    // The owner sees the badge state in the app: on the company, the user's companies and the inbox.
    const company = await client.req("GET", `${E}/companies/${companyId}`);
    expect(company.body.company).toMatchObject({ verification: "verified", reviewReason: null });
    expect(company.body.company.verifiedAt).toEqual(expect.any(String));
    const me = await client.req("GET", "/api/v1/auth/me");
    expect(me.body.user.companies[0]).toMatchObject({ id: companyId, verification: "verified" });
    const inbox = await client.req("GET", "/api/v1/notifications");
    expect(inbox.body.items[0]).toMatchObject({ kind: "employer_company_reviewed" });

    const told = delivered.find((d) => d.userId === owner.id && d.notification.kind === "employer_company_reviewed");
    expect(told?.notification).toEqual({
      kind: "employer_company_reviewed",
      companyId,
      companyName: "Oila Market",
      verification: "verified",
      reason: null,
    });
    expect(told?.text).toContain("Oila Market is verified");
    expect(told?.button).toBe("https://app.example.uz/employer/company");
  });

  it("refuses with a required reason that the owner sees as a code, and lets the owner ask again", async () => {
    const admin = await account("admin");
    const { client, companyId, user: owner } = await requested();
    const noReason = await admin.client.req("POST", `${A}/companies/${companyId}/verification`, { decision: "rejected" });
    expect(noReason.status).toBe(400);
    expect(noReason.body.error.code).toBe("reason_required");
    const badReason = await admin.client.req("POST", `${A}/companies/${companyId}/verification`, { decision: "rejected", reason: "rude" });
    expect(badReason.status).toBe(400);

    const refuse = await admin.client.req("POST", `${A}/companies/${companyId}/verification`, {
      decision: "rejected",
      reason: "not_found_in_registry",
    });
    expect(refuse.status).toBe(200);
    const company = await client.req("GET", `${E}/companies/${companyId}`);
    expect(company.body.company).toMatchObject({ verification: "rejected", reviewReason: "not_found_in_registry" });
    const told = delivered.find((d) => d.userId === owner.id && d.notification.kind === "employer_company_reviewed");
    expect(told?.text).toBe(
      "We could not verify Oila Market: the STIR was not found in the state registry. You can correct the details and ask again.",
    );

    const again = await client.req("POST", `${E}/companies/${companyId}/verification`, REQUEST);
    expect(again.status).toBe(200);
    expect(again.body.company).toMatchObject({ verification: "pending", reviewReason: null });
  });

  it("allows only the documented transitions", async () => {
    const admin = await account("admin");
    const { companyId } = await ownerWithCompany();
    const post = (decision: string, reason?: string) =>
      admin.client.req("POST", `${A}/companies/${companyId}/verification`, { decision, ...(reason ? { reason } : {}) });

    expect((await post("rejected", "other")).status).toBe(409); // nothing to refuse while unverified
    expect((await post("unverified")).status).toBe(409);
    expect((await post("verified")).status).toBe(200); // an admin may verify after checking by phone
    expect((await post("verified")).status).toBe(409);
    expect((await post("rejected", "other")).status).toBe(409);
    expect((await post("unverified")).status).toBe(200);
    const row = await db.query.companies.findFirst({ where: eq(companies.id, companyId) });
    expect(row).toMatchObject({ verification: "unverified", verifiedAt: null, verifiedBy: null });
    expect((await admin.client.req("POST", `${A}/companies/${randomUUID()}/verification`, { decision: "verified" })).status).toBe(404);
  });

  it("sends one admin alert per queue per hour, however many requests arrive", async () => {
    const admin = await account("admin");
    const second = await account("admin");
    await requested("First");
    await requested("Second", "302345678");
    await Promise.all([notifyAdminsOfReview("company"), notifyAdminsOfReview("company")]);
    const alerts = delivered.filter((d) => d.notification.kind === "admin_review_needed");
    expect(alerts.map((a) => a.userId).sort()).toEqual([admin.user.id, second.user.id].sort());

    // Another queue is counted on its own, and the hour passing allows the next alert.
    expect(await notifyAdminsOfReview("posting")).toBe(true);
    expect(await notifyAdminsOfReview("company", new Date(Date.now() + 61 * 60_000))).toBe(true);
  });
});

describe("identity changes after verification", () => {
  it("sets a verified or pending company back to unverified when its name or contacts change, not for other fields", async () => {
    const admin = await account("admin");
    const { client, companyId } = await requested();
    await admin.client.req("POST", `${A}/companies/${companyId}/verification`, { decision: "verified" });

    // Fields a verification does not vouch for, and unchanged identity values, keep the badge.
    const harmless = await client.req("PATCH", `${E}/companies/${companyId}`, { about: "We sell groceries", name: "Oila Market" });
    expect(harmless.body.company.verification).toBe("verified");

    const renamed = await client.req("PATCH", `${E}/companies/${companyId}`, { name: "Anor Bank" });
    expect(renamed.status).toBe(200);
    expect(renamed.body.company).toMatchObject({ verification: "unverified", verifiedAt: null });
    const row = await db.query.companies.findFirst({ where: eq(companies.id, companyId) });
    expect(row).toMatchObject({ verifiedAt: null, verifiedBy: null });
    const reset = await db.query.events.findFirst({
      where: and(eq(events.type, "company.verification_reset"), eq(events.entityId, companyId)),
    });
    expect(reset?.data).toEqual({ verification: "unverified", status: "verified", fields: ["name"] });

    // The same applies while a request waits: the admin would otherwise approve details that changed.
    expect((await client.req("POST", `${E}/companies/${companyId}/verification`, REQUEST)).status).toBe(200);
    const website = await client.req("PATCH", `${E}/companies/${companyId}`, { website: "https://example.uz" });
    expect(website.body.company.verification).toBe("unverified");
    const detail = await admin.client.req("GET", `${A}/companies/${companyId}`);
    expect(detail.body.history[0]).toMatchObject({ type: "company.verification_reset", details: { verification: "unverified" } });
  });
});

describe("directory and detail", () => {
  it("filters, searches and flags a STIR shared with another company", async () => {
    const admin = await account("admin");
    const a = await requested("Alpha Savdo");
    await requested("Beta Group", "301234567");
    const other = await ownerWithCompany("Gamma");
    await admin.client.req("POST", `${A}/companies/${other.companyId}/suspension`, { suspended: true, reason: "abuse" });

    const all = await admin.client.req("GET", `${A}/companies`);
    expect(all.body.total).toBe(3);
    expect(all.body.items.map((i: { name: string }) => i.name)).toEqual(["Gamma", "Beta Group", "Alpha Savdo"]);
    const pending = await admin.client.req("GET", `${A}/companies?verification=pending`);
    expect(pending.body.items.map((i: { name: string; duplicateStir: boolean }) => [i.name, i.duplicateStir])).toEqual([
      ["Alpha Savdo", true],
      ["Beta Group", true],
    ]);
    expect((await admin.client.req("GET", `${A}/companies?suspended=true`)).body.items.map((i: { name: string }) => i.name)).toEqual([
      "Gamma",
    ]);
    expect((await admin.client.req("GET", `${A}/companies?suspended=false`)).body.total).toBe(2);
    expect((await admin.client.req("GET", `${A}/companies?q=alpha`)).body.items).toHaveLength(1);
    expect((await admin.client.req("GET", `${A}/companies?q=301 234 567`)).body.total).toBe(2);
    expect((await admin.client.req("GET", `${A}/companies?q=${a.companyId}`)).body.items[0].id).toBe(a.companyId);
    expect((await admin.client.req("GET", `${A}/companies?q=%25`)).body.total).toBe(0);
    expect((await admin.client.req("GET", `${A}/companies?verification=nope`)).status).toBe(400);
  });

  it("returns exactly the documented fields, masks phones and records the view", async () => {
    const admin = await account("admin");
    const { companyId, user: owner } = await requested();
    await admin.client.req("POST", `${A}/companies/${companyId}/verification`, { decision: "verified", note: "Called +998 90 123 45 67" });

    const list = await admin.client.req("GET", `${A}/companies`);
    expect(Object.keys(list.body).sort()).toEqual(["items", "page", "pageSize", "total"]);
    expect(Object.keys(list.body.items[0]).sort()).toEqual(
      [
        // H6: how many applicants the company added itself (a count, never who).
        "addedApplicants",
        "city",
        "createdAt",
        "duplicateStir",
        // H13: employer health, counts and shares only.
        "health",
        "id",
        "kind",
        "livePostings",
        "membersCount",
        "name",
        "request",
        "suspended",
        "verification",
      ].sort(),
    );
    expect(Object.keys(list.body.items[0].request).sort()).toEqual(["legalName", "proof", "requestedAt", "stir"]);

    const r = await admin.client.req("GET", `${A}/companies/${companyId}`);
    expect(r.status).toBe(200);
    expect(Object.keys(r.body).sort()).toEqual(["claims", "company", "history", "members", "postings", "submissions"]);
    expect(r.body.claims).toEqual([]);
    expect(r.body.company).toMatchObject({ legalName: REQUEST.legalName, stir: "301234567", verification: "verified" });
    expect(r.body.company.verifiedByName).toBe(admin.user.displayName);
    expect(r.body.members).toEqual([
      {
        userId: owner.id,
        displayName: owner.displayName,
        role: "owner",
        phoneMasked: `+998 ** *** ${owner.phone!.slice(-4, -2)} ${owner.phone!.slice(-2)}`,
        telegramUsername: null,
        joinedAt: expect.any(String),
      },
    ]);
    const text = JSON.stringify(r.body.members);
    expect(text).not.toContain(owner.email!);
    expect(text).not.toContain(owner.phone!.slice(4));
    expect(r.body.postings).toEqual({});
    expect(r.body.submissions).toEqual({});
    expect(r.body.history.map((h: { type: string; actor: string }) => [h.actor, h.type])).toEqual([
      ["admin", "admin.company_verification"],
      ["employer", "company.verification_requested"],
      ["employer", "company.created"],
    ]);
    expect(r.body.history[0].note).toBe("Called +998 90 123 45 67");
    expect(r.body.history[1].note).toBeNull();

    const viewed = await db.query.events.findFirst({ where: and(eq(events.type, "admin.company_viewed"), eq(events.entityId, companyId)) });
    expect(viewed).toMatchObject({ actor: "admin", userId: admin.user.id, entityType: "company" });
    expect((await admin.client.req("GET", `${A}/companies/${randomUUID()}`)).status).toBe(404);
  });
});

describe("suspension", () => {
  it("blocks every employer write with company_suspended, keeps reads and leaving, and needs a reason", async () => {
    const admin = await account("admin");
    const { client, companyId, user: owner } = await ownerWithCompany();
    const invite = await client.req("POST", `${E}/companies/${companyId}/invites`, { role: "recruiter" });
    const code = new URL(invite.body.url).searchParams.get("code");
    const recruiter = await account();
    await recruiter.client.req("POST", `${E}/invites/accept`, { code });

    const noReason = await admin.client.req("POST", `${A}/companies/${companyId}/suspension`, { suspended: true });
    expect(noReason.status).toBe(400);
    expect(noReason.body.error.code).toBe("reason_required");
    const r = await admin.client.req("POST", `${A}/companies/${companyId}/suspension`, { suspended: true, reason: "misleading_vacancies" });
    expect(r.status).toBe(200);
    expect(r.body.company.suspended).toBe(true);
    expect((await admin.client.req("POST", `${A}/companies/${companyId}/suspension`, { suspended: true, reason: "fraud" })).status).toBe(
      409,
    );

    const writes: Array<["POST" | "PATCH" | "DELETE", string, unknown?]> = [
      ["PATCH", `${E}/companies/${companyId}`, { about: "Changed" }],
      ["POST", `${E}/companies/${companyId}/invites`, { role: "recruiter" }],
      ["PATCH", `${E}/companies/${companyId}/members/${recruiter.user.id}`, { role: "owner" }],
      ["DELETE", `${E}/companies/${companyId}/members/${recruiter.user.id}`],
      ["POST", `${E}/companies/${companyId}/verification`, REQUEST],
    ];
    for (const [method, url, body] of writes) {
      const res = await client.req(method, url, body);
      expect(res.status, `${method} ${url}`).toBe(403);
      expect(res.body.error.code).toBe("company_suspended");
    }
    // The workspace still loads, so it can show the banner with the reason.
    const company = await client.req("GET", `${E}/companies/${companyId}`);
    expect(company.body.company).toMatchObject({ suspended: true, suspendedReason: "misleading_vacancies" });
    const me = await client.req("GET", "/api/v1/auth/me");
    expect(me.body.user.companies[0].suspended).toBe(true);
    // Leaving harms no one and stays possible.
    expect((await recruiter.client.req("DELETE", `${E}/companies/${companyId}/members/${recruiter.user.id}`)).status).toBe(204);

    const restore = await admin.client.req("POST", `${A}/companies/${companyId}/suspension`, { suspended: false });
    expect(restore.status).toBe(200);
    expect(restore.body.company.suspended).toBe(false);
    expect((await client.req("PATCH", `${E}/companies/${companyId}`, { about: "Back" })).status).toBe(200);
    const after = await client.req("GET", `${E}/companies/${companyId}`);
    expect(after.body.company.suspendedReason).toBeNull();
    expect(owner.id).toBeTruthy();
    expect((await admin.client.req("POST", `${A}/companies/${companyId}/suspension`, { suspended: false })).status).toBe(409);
  });

  it("keeps pending companies of suspended accounts out of the Overview count", async () => {
    const admin = await account("admin");
    await requested("Waiting");
    const second = await requested("Suspended", "302345678");
    await admin.client.req("POST", `${A}/companies/${second.companyId}/suspension`, { suspended: true, reason: "fraud" });
    const r = await admin.client.req("GET", `${A}/analytics?days=7`);
    expect(r.status).toBe(200);
    expect(r.body.current.companiesPending).toBe(1);
  });
});

describe("audit", () => {
  it("records every admin action with whitelisted details only", async () => {
    const admin = await account("admin");
    const { companyId } = await requested();
    await admin.client.req("POST", `${A}/companies/${companyId}/verification`, {
      decision: "rejected",
      reason: "cannot_confirm_representative",
      note: "Owner phone +998901234567 did not answer",
    });
    await admin.client.req("GET", `${A}/companies/${companyId}`);
    await admin.client.req("POST", `${A}/companies/${companyId}/suspension`, { suspended: true, reason: "impersonation" });
    await admin.client.req("POST", `${A}/companies/${companyId}/suspension`, { suspended: false });

    const rows = (await auditRows(admin.client)).filter((r) => r.entityId === companyId);
    expect(rows.map((r) => [r.type, r.details])).toEqual([
      ["admin.company_suspension", { suspended: false }],
      ["admin.company_suspension", { suspended: true, reason: "impersonation" }],
      ["admin.company_viewed", {}],
      ["admin.company_verification", { decision: "rejected", verification: "rejected", reason: "cannot_confirm_representative" }],
    ]);
    expect(JSON.stringify(rows)).not.toContain("998901234567");
    expect(sanitizeAuditDetails({ note: "secret", proof: "x", decision: "verified" })).toEqual({ decision: "verified" });
  });
});

describe("notification kinds", () => {
  it("delivers workspace and admin kinds while the candidate side is paused", async () => {
    expect([...WORKSPACE_KINDS].sort()).toEqual([
      "admin_review_needed",
      // M5
      "employer_applicants_waiting",
      // H5
      "employer_brief",
      "employer_company_reviewed",
      // H7
      "employer_interview_outcome",
      "employer_interview_reminder",
      // M6
      "employer_invite_answered",
      // M5
      "employer_mention",
      "employer_new_applicant",
      // H7
      "employer_offer_answered",
      // M3
      "employer_posting_expiring",
      "employer_posting_reviewed",
      // H8
      "employer_weekly_report",
    ]);
    for (const kind of WORKSPACE_KINDS) expect(ESSENTIAL_KINDS.has(kind)).toBe(false);
    expect(bypassesPause({ kind: "employer_company_reviewed" })).toBe(true);
    expect(bypassesPause({ kind: "admin_review_needed" })).toBe(true);
    expect(bypassesPause({ kind: "interview_reminder" })).toBe(true);
    expect(bypassesPause({ kind: "match" })).toBe(false);

    const { user } = await account();
    await db.update(users).set({ paused: true }).where(eq(users.id, user.id));
    expect(await notify(user.id, { kind: "weekly_report", matched: 1, applied: 0, responses: 0, interviews: 0 })).toBeNull();
    const sent = await notify(user.id, {
      kind: "employer_company_reviewed",
      companyId: randomUUID(),
      companyName: "Oila Market",
      verification: "verified",
      reason: null,
    });
    expect(sent?.deliveredVia).toEqual(["telegram"]);
    expect(await db.select().from(notifications).where(eq(notifications.userId, user.id))).toHaveLength(1);
  });

  it("renders every new message in three languages with an Open button", () => {
    expect(missingTranslations().filter((k) => /^(company_|admin_review)/.test(k))).toEqual([]);
    const cases: Notification[] = [
      { kind: "employer_company_reviewed", companyId: randomUUID(), companyName: "Oila", verification: "verified", reason: null },
      { kind: "employer_company_reviewed", companyId: randomUUID(), companyName: "Oila", verification: "rejected", reason: "other" },
      { kind: "employer_company_reviewed", companyId: randomUUID(), companyName: "Oila", verification: "unverified", reason: null },
      { kind: "admin_review_needed", queue: "company" },
      { kind: "admin_review_needed", queue: "posting" },
      { kind: "admin_review_needed", queue: "report" },
    ];
    for (const locale of ["uz", "ru", "en"] as const) {
      for (const n of cases) {
        const rendered = renderText(locale, n);
        expect(rendered?.text, `${locale} ${JSON.stringify(n)}`).toMatch(/\S/);
        expect(rendered?.text).not.toMatch(/company_|admin_review|\{/);
        expect(rendered?.keyboard?.inline_keyboard[0]?.[0]).toBeDefined();
      }
    }
  });
});
