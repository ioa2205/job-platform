import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { db, sqlClient } from "../src/db/client.js";
import { aiUsage, applications, listings, matches, sources, users, vacancies, vacancyListings } from "../src/db/schema.js";
import { stopQueue } from "../src/jobs/queue.js";
import { Client, newApp, resetDb } from "./helpers.js";

let app: Awaited<ReturnType<typeof newApp>>;
beforeAll(async () => {
  app = await newApp();
});
beforeEach(resetDb);
afterAll(async () => {
  await app.close();
  await stopQueue();
  await sqlClient.end();
});

async function source(kind: "hh" | "telegram_channel" | "manual", enabled = true) {
  const [row] = await db.insert(sources).values({ kind, handle: randomUUID(), enabled }).returning();
  return row!;
}
async function job(sourceId?: string, values: Partial<typeof vacancies.$inferInsert> = {}, addedByUserId: string | null = null) {
  const [row] = await db
    .insert(vacancies)
    .values({
      title: "Software engineer",
      company: "Public Company",
      city: "Tashkent",
      workFormat: "remote",
      salaryMin: 12_000_000,
      salaryCurrency: "UZS",
      salaryPeriod: "month",
      salaryGross: false,
      description: "Recruiter contact: hidden@example.com",
      applyMethods: [{ type: "email", value: "hidden@example.com" }],
      fingerprint: randomUUID(),
      searchText: "software engineer",
      ...values,
    })
    .returning();
  if (sourceId) await link(row!.id, sourceId, addedByUserId);
  return row!;
}
async function link(vacancyId: string, sourceId: string, addedByUserId: string | null = null) {
  const [listing] = await db
    .insert(listings)
    .values({ sourceId, externalId: randomUUID(), addedByUserId, rawText: "Not public API content" })
    .returning();
  await db.insert(vacancyListings).values({ vacancyId, listingId: listing!.id });
}

describe("public landing-page jobs", () => {
  it("returns a bounded, diverse public projection without creating matches or AI usage", async () => {
    const hh = await source("hh"),
      telegram = await source("telegram_channel");
    const old = new Date(Date.now() - 3600_000);
    for (let i = 0; i < 8; i++) await job(hh.id, { company: "One Company", firstSeenAt: new Date(old.getTime() + i * 1000) });
    const incomplete = await job(telegram.id, {
      company: null,
      city: null,
      workFormat: null,
      salaryMin: null,
      salaryCurrency: null,
      salaryPeriod: null,
      firstSeenAt: old,
    });
    await job(hh.id, { company: "Another Company", firstSeenAt: old });
    await job(hh.id, { company: "Third Company", firstSeenAt: old });
    await job(hh.id, { company: "Fourth Company", firstSeenAt: old });
    const r = await new Client(app).req("GET", "/api/v1/public/jobs");
    expect(r.status).toBe(200);
    expect(r.headers["cache-control"]).toBe("public, max-age=30");
    expect(r.body.items).toHaveLength(6);
    expect(r.body.items.filter((j: any) => j.company === "One Company")).toHaveLength(2);
    expect(r.body.items.find((j: any) => j.id === incomplete.id)).toMatchObject({
      company: null,
      salaryMin: null,
    });
    expect(Object.keys(r.body.items[0]).sort()).toEqual(
      [
        "id",
        "title",
        "company",
        "city",
        "workFormat",
        "salaryMin",
        "salaryMax",
        "salaryCurrency",
        "salaryPeriod",
        "salaryGross",
        "firstSeenAt",
      ].sort(),
    );
    expect(JSON.stringify(r.body)).not.toContain("hidden@example.com");
    expect(await db.select().from(matches)).toHaveLength(0);
    expect(await db.select().from(aiUsage)).toHaveLength(0);
    expect(await db.select().from(applications)).toHaveLength(0);
    expect((await new Client(app).req("GET", "/api/v1/feed")).status).toBe(401);
    expect((await new Client(app).req("GET", `/api/v1/vacancies/${incomplete.id}`)).status).toBe(401);
  });

  it("excludes private, historical manual, mixed and unattributed records", async () => {
    const hh = await source("hh"),
      manual = await source("manual");
    const [owner] = await db.insert(users).values({ email: "owner@example.com" }).returning();
    const visible = await job(hh.id);
    await job(hh.id, { ownerUserId: owner!.id });
    await job(manual.id, {}, owner!.id);
    await job(manual.id); // An unattributed legacy manual listing fails closed.
    const mixed = await job(hh.id);
    await link(mixed.id, manual.id, owner!.id);
    await job(); // No public collection provenance.
    await job(hh.id, {}, owner!.id); // A person-added listing, even under a nonmanual source.
    const mixedNonmanual = await job(hh.id);
    await link(mixedNonmanual.id, hh.id, owner!.id);
    const r = await new Client(app).req("GET", "/api/v1/public/jobs");
    expect(r.body.items.map((j: any) => j.id)).toEqual([visible.id]);
  });

  it("omits closed, stale, foreign-market and dangerous jobs while retaining incomplete safe ones", async () => {
    const hh = await source("hh"),
      disabled = await source("telegram_channel", false);
    const past = new Date(Date.now() - 86400_000);
    await job(hh.id, { status: "expired" });
    await job(hh.id, { status: "removed" });
    await job(hh.id, { expiresAt: past });
    await job(hh.id, { deadline: past });
    await job(hh.id, { lastSeenAt: new Date(Date.now() - 366 * 86400_000) });
    await job(hh.id, { firstSeenAt: new Date(Date.now() - 8 * 86400_000) });
    await job(hh.id, { firstSeenAt: new Date(Date.now() + 86400_000) });
    await job(hh.id, { market: "kz" });
    await job(hh.id, { flags: [{ code: "payment_request", severity: "danger" }] });
    await job(hh.id, { scamScore: 60 });
    await job(hh.id, { salaryMin: 5_000_000, salaryMax: 7_000_000_000_000 });
    await job(disabled.id);
    expect((await new Client(app).req("GET", "/api/v1/public/jobs")).body.items).toEqual([]);
    const safe = await job(hh.id, { salaryMin: null, city: null, flags: [{ code: "salary_unknown", severity: "info" }] });
    expect((await new Client(app).req("GET", "/api/v1/public/jobs")).body.items.map((j: any) => j.id)).toEqual([safe.id]);
  });

  it("prefers clear, informative recent roles with employer variety rather than the newest vague title", async () => {
    const hh = await source("hh");
    const vague = await job(hh.id, { title: "Company Name", company: "Company Name", salaryMin: null, city: null, workFormat: null });
    const detailed = [];
    for (let n = 0; n < 6; n++) {
      detailed.push(
        await job(hh.id, {
          title: `Specific role ${n}`,
          company: `Employer ${n}`,
          firstSeenAt: new Date(Date.now() - 2 * 86400_000),
          skills: ["Excel"],
          requirements: ["Relevant experience"],
        }),
      );
    }
    const r = await new Client(app).req("GET", "/api/v1/public/jobs");
    expect(r.status).toBe(200);
    expect(r.body.items.map((j: any) => j.id).sort()).toEqual(detailed.map((j) => j.id).sort());
    expect(r.body.items.some((j: any) => j.id === vague.id)).toBe(false);
    expect(JSON.stringify(r.body)).not.toMatch(/detailScore|source|scamScore/);
    // The public display selection never removes anything from the underlying catalogue.
    expect(await db.query.vacancies.findFirst({ where: (v, { eq }) => eq(v.id, vague.id) })).toBeTruthy();
  });
});
