/**
 * HIRING_PLAN.md H15: a vacancy published a moment ago is found by search, before the background job that matches
 * it to every candidate (`match-vacancy`) has reached this person.
 */
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { setAiProvider } from "../src/ai/index.js";
import { config } from "../src/config.js";
import { db, sqlClient } from "../src/db/client.js";
import { companies, matches, users } from "../src/db/schema.js";
import type { App } from "../src/http/server.js";
import { stopQueue } from "../src/jobs/queue.js";
import { candidateWithMatch } from "./fixtures.js";
import { Client, newApp, resetDb } from "./helpers.js";

let app: App;
beforeAll(async () => {
  app = await newApp();
});
beforeEach(async () => {
  config.EMPLOYER_SIDE = "on";
  setAiProvider(null);
  await resetDb();
});
afterAll(async () => {
  config.EMPLOYER_SIDE = "off";
  await app.close();
  await stopQueue();
  await sqlClient.end();
});

const CONTENT = {
  title: "Buxgalter",
  description: "Oila Market do‘konlar tarmog‘iga tajribali buxgalter kerak. Birlamchi hujjatlar, 1C da hisob yuritish va oylik hisobotlar.",
  responsibilities: ["1C da hisob yuritish", "Oylik hisobotlarni tayyorlash"],
  mustHaves: ["2 yil tajriba", "1C va Excel"],
  skills: ["1C", "Excel"],
  salaryMin: 7_000_000,
  salaryMax: 9_000_000,
  salaryCurrency: "UZS",
  salaryPeriod: "month",
  city: "Toshkent",
  workFormat: "office",
  extraContacts: [{ type: "phone", value: "+998 90 123 45 67" }],
};

async function account() {
  const client = new Client(app);
  const email = `${randomUUID()}@example.com`;
  expect((await client.req("POST", "/api/v1/auth/register", { email, password: "Hiring-search-test-42!", locale: "en" })).status).toBe(201);
  const [user] = await db.select().from(users).where(eq(users.email, email));
  return { client, user: user! };
}

/** A candidate whose catalogue was matched before the vacancy existed (one collected vacancy). */
async function candidate() {
  const { c, userId } = await candidateWithMatch(app, { email: `${randomUUID()}@example.com` });
  expect((await c.req("GET", "/api/v1/feed?tab=new")).status).toBe(200);
  return { client: c, user: { id: userId } };
}

/** A verified company's vacancy, published without running `match-vacancy`. */
async function publish() {
  const owner = await account();
  const r = await owner.client.req("POST", "/api/v1/employer/companies", { name: "Oila Market", kind: "company", city: "toshkent" });
  expect(r.status).toBe(201);
  const companyId = r.body.company.id as string;
  await db.update(companies).set({ verification: "verified", verifiedAt: new Date() }).where(eq(companies.id, companyId));
  const base = `/api/v1/employer/companies/${companyId}/postings`;
  const draft = await owner.client.req("POST", base, { content: CONTENT });
  const published = await owner.client.req("POST", `${base}/${draft.body.posting.id}/publish`);
  expect(published.body.outcome).toBe("published");
  return { owner, companyId, posting: `${base}/${draft.body.posting.id}`, vacancyId: published.body.posting.vacancyId as string };
}

const found = (body: { items: Array<{ vacancy: { id: string } }> }, id: string) => body.items.some((i) => i.vacancy.id === id);
const matchOf = (userId: string, vacancyId: string) =>
  db.query.matches.findFirst({ where: and(eq(matches.userId, userId), eq(matches.vacancyId, vacancyId)) });

describe("search and new vacancies", () => {
  it("finds a vacancy published a moment ago, with the fit its page shows", async () => {
    const viewer = await candidate();
    const { vacancyId } = await publish();

    // Without a search nothing is scored: the background job brings it to the feed.
    expect(found((await viewer.client.req("GET", "/api/v1/feed?tab=new")).body, vacancyId)).toBe(false);
    expect(await matchOf(viewer.user.id, vacancyId)).toBeUndefined();

    const search = await viewer.client.req("GET", "/api/v1/feed?tab=new&q=buxgalter");
    expect(search.status).toBe(200);
    expect(found(search.body, vacancyId)).toBe(true);
    expect(found((await viewer.client.req("GET", "/api/v1/feed?tab=explore&q=Buxgalter")).body, vacancyId)).toBe(true);

    const item = search.body.items.find((i: { vacancy: { id: string } }) => i.vacancy.id === vacancyId);
    const page = await viewer.client.req("GET", `/api/v1/vacancies/${vacancyId}`);
    expect(page.body.match.assessment).toEqual(item.match.assessment);
    expect(item.vacancy.employer).toEqual({ name: "Oila Market", verified: true });
  });

  it("scores only what fits the search, and never a vacancy candidates cannot see", async () => {
    const viewer = await candidate();
    const { posting, vacancyId, owner, companyId } = await publish();

    await viewer.client.req("GET", "/api/v1/feed?tab=explore&q=dasturchi");
    expect(await matchOf(viewer.user.id, vacancyId)).toBeUndefined();

    expect((await owner.client.req("POST", `${posting}/pause`)).status).toBe(200);
    expect(found((await viewer.client.req("GET", "/api/v1/feed?tab=new&q=buxgalter")).body, vacancyId)).toBe(false);
    expect(await matchOf(viewer.user.id, vacancyId)).toBeUndefined();

    expect((await owner.client.req("POST", `${posting}/resume`)).status).toBe(200);
    await db.update(companies).set({ suspendedAt: new Date(), suspendedReason: "fraud" }).where(eq(companies.id, companyId));
    expect(found((await viewer.client.req("GET", "/api/v1/feed?tab=new&q=buxgalter")).body, vacancyId)).toBe(false);
    expect(await matchOf(viewer.user.id, vacancyId)).toBeUndefined();
  });
});
