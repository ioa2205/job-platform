/**
 * EMPLOYER_SIDE=admins (LAUNCH_PLAN.md L1): the owner previews the employer side in production. Admin accounts use
 * all of it; everyone else sees exactly what `off` shows, and company vacancies never reach candidates or the public.
 */
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { config } from "../src/config.js";
import { db, sqlClient } from "../src/db/client.js";
import { companies, postings, users, vacancies } from "../src/db/schema.js";
import { buildServer, type App } from "../src/http/server.js";
import { stopQueue } from "../src/jobs/queue.js";
import { senderFor } from "../src/modules/applications/senders.js";
import { postToJobsChannel, setJobsChannelTransport } from "../src/modules/employers/jobs-channel.js";
import { publicVacancy } from "../src/modules/vacancies/visibility.js";
import { Client, resetDb } from "./helpers.js";

let app: App;
const saved = { web: config.WEB_APP_URL, channel: config.TELEGRAM_JOBS_CHANNEL };
beforeAll(async () => {
  app = await buildServer();
  await app.ready();
  config.WEB_APP_URL = "https://app.example.uz";
});
beforeEach(async () => {
  config.EMPLOYER_SIDE = "admins";
  config.EMPLOYER_REVIEW_UNVERIFIED = true;
  config.TELEGRAM_JOBS_CHANNEL = "";
  setJobsChannelTransport(null);
  await resetDb();
});
afterAll(async () => {
  config.EMPLOYER_SIDE = "off";
  config.WEB_APP_URL = saved.web;
  config.TELEGRAM_JOBS_CHANNEL = saved.channel;
  setJobsChannelTransport(null);
  await app.close();
  await stopQueue();
  await sqlClient.end();
});

const E = "/api/v1/employer";

const CONTENT = {
  title: "Buxgalter",
  description: "Oila Market do‘konlar tarmog‘iga tajribali buxgalter kerak. Birlamchi hujjatlar, 1C da hisob yuritish va oylik hisobotlar.",
  responsibilities: ["1C da hisob yuritish"],
  requirements: ["2 yil tajriba"],
  benefits: [],
  skills: ["1C", "Excel"],
  languagesRequired: [],
  salaryMin: 7_000_000,
  salaryMax: 9_000_000,
  salaryCurrency: "UZS",
  salaryPeriod: "month",
  city: "Toshkent",
  workFormat: "office",
  extraContacts: [],
};

async function account(role: "candidate" | "admin" = "candidate") {
  const client = new Client(app);
  const email = `${randomUUID()}@example.com`;
  const res = await client.req("POST", "/api/v1/auth/register", { email, password: "Employer-preview-test-42!", locale: "en" });
  expect(res.status).toBe(201);
  const [user] = await db.update(users).set({ role }).where(eq(users.email, email)).returning();
  return { client, user: user! };
}

/** An admin's verified test company with one live vacancy. */
async function adminVacancy() {
  const admin = await account("admin");
  const c = await admin.client.req("POST", `${E}/companies`, { name: "Preview Test", kind: "company", city: "toshkent" });
  expect(c.status).toBe(201);
  const companyId = c.body.company.id as string;
  await db.update(companies).set({ verification: "verified", verifiedAt: new Date() }).where(eq(companies.id, companyId));
  const d = await admin.client.req("POST", `${E}/companies/${companyId}/postings`, { content: CONTENT });
  expect(d.status).toBe(201);
  const p = await admin.client.req("POST", `${E}/companies/${companyId}/postings/${d.body.posting.id}/publish`);
  expect(p.status, JSON.stringify(p.body)).toBe(200);
  expect(p.body.outcome).toBe("published");
  return { admin, companyId, postingId: d.body.posting.id as string, vacancyId: p.body.posting.vacancyId as string };
}

describe("EMPLOYER_SIDE=admins", () => {
  it("opens the employer side to admin accounts only", async () => {
    const anonymous = new Client(app);
    const candidate = await account();
    const admin = await account("admin");

    const cfg = await anonymous.req("GET", "/api/v1/auth/config");
    expect(cfg.body.employerEnabled).toBe(false);
    // The answer depends on who asks, so no shared cache may keep it.
    expect(cfg.headers["cache-control"]).toContain("private");
    expect((await candidate.client.req("GET", "/api/v1/auth/config")).body.employerEnabled).toBe(false);
    expect((await admin.client.req("GET", "/api/v1/auth/config")).body.employerEnabled).toBe(true);

    for (const c of [anonymous, candidate.client]) {
      for (const [method, url, body] of [
        ["GET", `${E}/companies`],
        ["POST", `${E}/companies`, { name: "Sneaky", kind: "company" }],
        ["PUT", `${E}/workspace`, { workspace: "employer" }],
      ] as const) {
        const r = await c.req(method, url, body);
        expect(r.status, `${method} ${url}`).toBe(404);
        expect(r.body.error).toEqual({ code: "not_found", message: "Route not found" });
      }
    }

    const created = await admin.client.req("POST", `${E}/companies`, { name: "Preview Test", kind: "company" });
    expect(created.status).toBe(201);
    const me = await admin.client.req("GET", "/api/v1/auth/me");
    expect(me.body.user.homeWorkspace).toBe("employer");
    expect(me.body.user.companies).toHaveLength(1);

    // The same account loses everything again when its admin role goes away.
    await db.update(users).set({ role: "candidate" }).where(eq(users.id, admin.user.id));
    const after = await admin.client.req("GET", "/api/v1/auth/me");
    expect(after.body.user.homeWorkspace).toBe("candidate");
    expect(after.body.user.companies).toEqual([]);
    expect((await admin.client.req("GET", `${E}/companies`)).status).toBe(404);

    // Applying on the platform is offered to admins only.
    const channels = async (c: Client) =>
      ((await c.req("GET", "/api/v1/capabilities")).body.channels as Array<{ channel: string }>).map((x) => x.channel);
    const admin2 = await account("admin");
    expect(await channels(admin2.client)).toContain("platform");
    expect(await channels(candidate.client)).not.toContain("platform");
    const assistant = async (c: Client) =>
      ((await c.req("GET", "/api/v1/assistant")).body.channels as Array<{ channel: string }>).map((x) => x.channel);
    expect(await assistant(admin2.client)).toContain("platform");
    expect(await assistant(candidate.client)).not.toContain("platform");
  });

  it("shows a company's vacancy to admin accounts only, and nothing publicly", async () => {
    const { admin, postingId, vacancyId } = await adminVacancy();
    const candidate = await account();

    expect((await admin.client.req("GET", `/api/v1/vacancies/${vacancyId}`)).status).toBe(200);
    expect((await candidate.client.req("GET", `/api/v1/vacancies/${vacancyId}`)).status).toBe(404);
    expect((await new Client(app).req("GET", `/api/v1/public/vacancies/${vacancyId}`)).status).toBe(404);
    expect((await candidate.client.req("GET", `/api/v1/public/vacancies/${vacancyId}`)).status).toBe(404);
    // The owner may open the share link to check the page; the answer depends on who asks, so nothing caches it.
    const own = await admin.client.req("GET", `/api/v1/public/vacancies/${vacancyId}`);
    expect(own.status).toBe(200);
    expect(own.headers["cache-control"]).toBe("private, no-store");
    expect((await admin.client.req("GET", "/api/v1/auth/config")).body.employerPublic).toBe(false);

    // Hidden from public lists, but still a merge target for collection, which must not depend on the setting.
    const where = (purpose: "show" | "merge") => and(eq(vacancies.id, vacancyId), publicVacancy(purpose));
    expect(await db.select({ id: vacancies.id }).from(vacancies).where(where("show"))).toHaveLength(0);
    expect(await db.select({ id: vacancies.id }).from(vacancies).where(where("merge"))).toHaveLength(1);

    // Never posted to the public jobs channel during the preview.
    const sent: string[] = [];
    config.TELEGRAM_JOBS_CHANNEL = "@ish_test_jobs";
    setJobsChannelTransport({
      send: async (_chat, html) => {
        sent.push(html);
        return 1;
      },
      edit: async () => {},
      remove: async () => {},
    });
    expect(await postToJobsChannel(postingId)).toBe(false);
    expect(sent).toHaveLength(0);
    expect((await db.query.postings.findFirst({ where: eq(postings.id, postingId) }))!.channelMessageId).toBeNull();

    // The platform sender runs, because admins can apply to the preview vacancy.
    expect(senderFor("platform")).not.toBeNull();

    // Opening the side to everyone shows the same vacancy to candidates and the public.
    config.EMPLOYER_SIDE = "on";
    expect((await candidate.client.req("GET", `/api/v1/vacancies/${vacancyId}`)).status).toBe(200);
    const shared = await new Client(app).req("GET", `/api/v1/public/vacancies/${vacancyId}`);
    expect(shared.status).toBe(200);
    expect(shared.headers["cache-control"]).toBe("public, max-age=60");
    expect((await new Client(app).req("GET", "/api/v1/auth/config")).body.employerPublic).toBe(true);

    // And `off` stops the platform sender.
    config.EMPLOYER_SIDE = "off";
    expect(senderFor("platform")).toBeNull();
  });
});
