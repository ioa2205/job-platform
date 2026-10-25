import { eq, sql } from "drizzle-orm";
import { expect } from "vitest";
import { db } from "../src/db/client.js";
import { listings, matches, sources, users, vacancies } from "../src/db/schema.js";
import type { App } from "../src/http/server.js";
import { matchUser } from "../src/modules/matching/service.js";
import { processListing } from "../src/modules/vacancies/pipeline.js";
import { Client } from "./helpers.js";

export const PASSWORD = "a-strong-passphrase-42";

/** A vacancy that asks for applications by email. */
export const EMAIL_VACANCY = [
  "Xodim kerak!",
  "Kompaniya: Anor Bank",
  "Lavozim: Buxgalter",
  "Maosh: 7-9 mln so'm",
  "Manzil: Toshkent, Yunusobod",
  "Talablar:",
  "- 2 yil tajriba",
  "- 1C, Excel",
  "Rezyume: hr@anorbank.uz",
].join("\n");

export async function signedIn(app: App, email: string): Promise<Client> {
  const c = new Client(app);
  const r = await c.req("POST", "/api/v1/auth/register", { email, password: PASSWORD, displayName: "Dilnoza Karimova", locale: "uz" });
  expect(r.status).toBe(201);
  return c;
}

export async function addVacancy(text: string, externalId: string): Promise<string[]> {
  const [src] = await db.insert(sources).values({ kind: "telegram_channel", handle: "testjobs" }).onConflictDoNothing().returning();
  const sourceId = src?.id ?? (await db.query.sources.findFirst({ where: eq(sources.handle, "testjobs") }))!.id;
  const [listing] = await db
    .insert(listings)
    .values({ sourceId, externalId, url: `https://t.me/testjobs/${externalId}`, rawText: text })
    .returning();
  return (await processListing(listing!.id)).newVacancyIds;
}

/** A candidate with confirmed facts and preferences for accountant jobs, matched against the given vacancy. */
export async function candidateWithMatch(app: App, opts: { email?: string; vacancy?: string; externalId?: string } = {}) {
  const email = opts.email ?? "dilnoza@example.com";
  const c = await signedIn(app, email);
  const facts: Array<[string, string, Record<string, unknown>]> = [
    [
      "experience",
      "Buxgalter — Korzinka",
      { title: "Buxgalter", company: "Korzinka", start: "2020-01", current: true, description: "1C da hisob yuritish." },
    ],
    ["skill", "1C", { name: "1C" }],
    ["skill", "Excel", { name: "Excel" }],
    ["contact", email, { type: "email", value: email }],
  ];
  for (const [kind, text, data] of facts) expect((await c.req("POST", "/api/v1/profile/facts", { kind, text, data })).status).toBe(201);
  await c.req("PUT", "/api/v1/profile/preferences", {
    targetRoles: ["Buxgalter"],
    salaryMin: null,
    salaryCurrency: "UZS",
    salaryPeriod: "month",
    locations: [],
    workFormats: [],
    schedules: [],
    dealBreakers: [],
    blockedCompanies: [],
    alertMinScore: 75,
    instantAlerts: true,
    digestHour: 9,
  });
  const [vacancyId] = await addVacancy(opts.vacancy ?? EMAIL_VACANCY, opts.externalId ?? "1");
  const user = (await db.query.users.findFirst({ where: eq(users.email, email) }))!;
  await db.update(users).set({ onboardingStep: "done" }).where(eq(users.id, user.id));
  const matched = await matchUser(user.id);
  const match = await db.query.matches.findFirst({ where: eq(matches.vacancyId, vacancyId!) });
  if (!match) {
    const row = vacancyId ? await db.query.vacancies.findFirst({ where: eq(vacancies.id, vacancyId) }) : null;
    const [clock] = await db.execute<{ at: string }>(sql`select clock_timestamp()::text as at`);
    throw new Error(
      `Generated fixture has no match: ${JSON.stringify({ matched, vacancyId, status: row?.status, lastSeenAt: row?.lastSeenAt, postgresClock: clock?.at, nodeClock: new Date().toISOString() })}`,
    );
  }
  return { c, userId: user.id, vacancyId: vacancyId!, matchId: match!.id };
}

export async function vacancyById(id: string) {
  return (await db.query.vacancies.findFirst({ where: eq(vacancies.id, id) }))!;
}
