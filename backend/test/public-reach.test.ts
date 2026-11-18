/**
 * "Who you reach" on the employer front page (LAUNCH_PLAN.md L4): coarse counts, null below a floor, only where the
 * employer side is open to the visitor, and never anything about a person.
 */
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { config } from "../src/config.js";
import { db, sqlClient } from "../src/db/client.js";
import { users, vacancies } from "../src/db/schema.js";
import { stopQueue } from "../src/jobs/queue.js";
import { coarse, forgetReach, REACH_MIN_PROFILES, REACH_MIN_VACANCIES } from "../src/modules/employers/reach.js";
import { Client, newApp, resetDb } from "./helpers.js";

let app: Awaited<ReturnType<typeof newApp>>;
beforeAll(async () => {
  app = await newApp();
});
beforeEach(async () => {
  config.EMPLOYER_SIDE = "on";
  forgetReach();
  await resetDb();
});
afterAll(async () => {
  config.EMPLOYER_SIDE = "off";
  await app.close();
  await stopQueue();
  await sqlClient.end();
});

const URL = "/api/v1/public/reach";

async function seekers(n: number, values: Partial<typeof users.$inferInsert> = {}) {
  await db
    .insert(users)
    .values(Array.from({ length: n }, () => ({ email: `${randomUUID()}@example.com`, onboardingStep: "done" as const, ...values })));
}

async function jobs(n: number, values: Partial<typeof vacancies.$inferInsert> = {}) {
  await db.insert(vacancies).values(
    Array.from({ length: n }, () => ({
      title: "Buxgalter",
      description: "Hisob yuritish",
      fingerprint: randomUUID(),
      searchText: "buxgalter",
      ...values,
    })),
  );
}

describe("public reach", () => {
  it("rounds down and leaves out numbers below the floor", () => {
    expect(coarse(99, 100)).toBeNull();
    expect(coarse(100, 100)).toBe(100);
    expect(coarse(137, 100)).toBe(130);
    expect(coarse(1_289, 100)).toBe(1_200);
  });

  it("says nothing while the audience is small", async () => {
    await seekers(5);
    await jobs(3);
    const res = await new Client(app).req("GET", URL);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ profiles: null, vacanciesThisWeek: null });
    expect(res.headers["cache-control"]).toBe("public, max-age=600");
  });

  it("counts only finished, active, unpaused job seekers and fresh, visible vacancies", async () => {
    await seekers(REACH_MIN_PROFILES + 17);
    // None of these count: unfinished profile, paused, suspended, admin.
    await seekers(30, { onboardingStep: "preferences" });
    await seekers(30, { paused: true });
    await seekers(30, { status: "suspended" });
    await seekers(30, { role: "admin" });
    await jobs(REACH_MIN_VACANCIES + 4);
    // None of these count: older than a week, expired, another market, likely scam.
    await jobs(30, { firstSeenAt: new Date(Date.now() - 8 * 86_400_000) });
    await jobs(30, { status: "expired" });
    await jobs(30, { market: "kz" });
    await jobs(30, { scamScore: 99 });

    const res = await new Client(app).req("GET", URL);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ profiles: 110, vacanciesThisWeek: 50 });
  });

  it("answers from a short cache instead of counting on every visit", async () => {
    const client = new Client(app);
    expect((await client.req("GET", URL)).body.profiles).toBeNull();
    await seekers(REACH_MIN_PROFILES);
    expect((await client.req("GET", URL)).body.profiles).toBeNull();
    forgetReach();
    expect((await client.req("GET", URL)).body.profiles).toBe(100);
  });

  it("is an unknown route while the employer side is off, and admin-only in the preview", async () => {
    config.EMPLOYER_SIDE = "off";
    expect((await new Client(app).req("GET", URL)).status).toBe(404);

    config.EMPLOYER_SIDE = "admins";
    expect((await new Client(app).req("GET", URL)).status).toBe(404);
    const admin = new Client(app);
    const email = `${randomUUID()}@example.com`;
    expect((await admin.req("POST", "/api/v1/auth/register", { email, password: "Reach-preview-test-42!", locale: "en" })).status).toBe(
      201,
    );
    await db.update(users).set({ role: "admin" }).where(eq(users.email, email));
    const res = await admin.req("GET", URL);
    expect(res.status).toBe(200);
    expect(res.headers["cache-control"]).toBe("private, no-store");
  });
});
