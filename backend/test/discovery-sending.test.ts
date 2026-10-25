import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
vi.hoisted(() => {
  process.env.CANDIDATE_ASSESSMENT_MODE = "enabled";
});
import { eq } from "drizzle-orm";
import { setAiProvider } from "../src/ai/index.js";
import { config } from "../src/config.js";
import { db, sqlClient } from "../src/db/client.js";
import { aiUsage, applications, matches, preferences, users, vacancies } from "../src/db/schema.js";
import { stopQueue } from "../src/jobs/queue.js";
import { registerSender, unregisterSender, type ChannelSender } from "../src/modules/applications/senders.js";
import { retryApplication, scheduleSend, sendApplication } from "../src/modules/applications/sending.js";
import { createApplication, prepareApplication } from "../src/modules/applications/service.js";
import { considerAutopilot } from "../src/modules/assistant/autopilot.js";
import { getSettings, updateSettings } from "../src/modules/assistant/service.js";
import { sendMatchAlert } from "../src/modules/notifications/alerts.js";
import { candidateWithMatch } from "./fixtures.js";
import { newApp, resetDb } from "./helpers.js";

let app: Awaited<ReturnType<typeof newApp>>;
let senderCalls = 0;
const sender: ChannelSender = {
  channel: "email",
  async available() {
    return { ok: true };
  },
  async send() {
    senderCalls++;
    return { ok: true, evidence: { kind: "email_sent", details: "fake only" } };
  },
};
beforeAll(async () => {
  app = await newApp();
});
beforeEach(async () => {
  config.CANDIDATE_ASSESSMENT_MODE = "enabled";
  setAiProvider(null);
  await resetDb();
  senderCalls = 0;
  registerSender(sender);
});
afterAll(async () => {
  unregisterSender("email");
  await app.close();
  await stopQueue();
  await sqlClient.end();
});

async function candidate() {
  const ctx = await candidateWithMatch(app);
  await db.update(preferences).set({ hardRules: {}, salaryGross: false }).where(eq(preferences.userId, ctx.userId));
  await db
    .update(vacancies)
    .set({
      salaryMin: 7000000,
      salaryMax: 9000000,
      salaryCurrency: "UZS",
      salaryPeriod: "month",
      salaryGross: false,
      languagesRequired: [],
      experienceYearsMin: null,
    })
    .where(eq(vacancies.id, ctx.vacancyId));
  return ctx;
}
async function prepared(origin: "candidate" | "autopilot" = "autopilot") {
  const ctx = await candidate();
  const result = await createApplication(ctx.userId, ctx.matchId, { channel: "email", origin });
  const prepared = await prepareApplication(result.application.id);
  expect(prepared?.status).toBe("prepared");
  return { ...ctx, application: prepared! };
}

describe("enabled assessment keeps conservative automatic sending gates", () => {
  it("keeps the legacy score threshold and independently checks the Autopilot salary floor", async () => {
    const ctx = await candidate();
    const history = await db
      .insert(vacancies)
      .values(
        Array.from({ length: 5 }, (_, i) => ({ title: `Generated review ${i}`, fingerprint: `review-${i}`, searchText: "generated" })),
      )
      .returning();
    await db.insert(applications).values(
      history.map((job) => ({
        userId: ctx.userId,
        vacancyId: job.id,
        channel: "email" as const,
        target: "fake@example.com",
        language: "en" as const,
        status: "test_recorded" as const,
        origin: "candidate" as const,
      })),
    );
    await updateSettings(ctx.userId, { levels: { email: 3 }, autopilot: { minScore: 75 } });
    await db.update(matches).set({ score: 74 }).where(eq(matches.id, ctx.matchId));
    expect(await considerAutopilot(ctx.matchId)).toBe("below_score");
    await db.update(matches).set({ score: 100 }).where(eq(matches.id, ctx.matchId));
    await updateSettings(ctx.userId, { autopilot: { salaryMin: 10000000 } });
    expect(await considerAutopilot(ctx.matchId)).toBe("risk");
    expect((await db.select().from(applications)).length).toBe(5);
    expect(senderCalls).toBe(0);
  });

  it("rejects an expired vacancy at approval even if its status was not refreshed", async () => {
    const ctx = await prepared();
    await db
      .update(vacancies)
      .set({ expiresAt: new Date(Date.now() - 60000) })
      .where(eq(vacancies.id, ctx.vacancyId));
    await expect(scheduleSend(ctx.application, await getSettings(ctx.userId), "assistant")).rejects.toMatchObject({
      code: "candidate_clarification_required",
    });
    expect((await db.query.applications.findFirst({ where: eq(applications.id, ctx.application.id) }))?.status).toBe("prepared");
    expect(senderCalls).toBe(0);
  });

  it("rechecks the current Autopilot salary floor immediately before the send", async () => {
    const ctx = await prepared();
    const scheduled = await scheduleSend(ctx.application, await getSettings(ctx.userId), "assistant");
    await updateSettings(ctx.userId, { autopilot: { salaryMin: 10000000 } });
    expect(await sendApplication(scheduled.id, new Date(scheduled.sendAt!.getTime() + 1000))).toBe("skipped");
    expect((await db.query.applications.findFirst({ where: eq(applications.id, scheduled.id) }))?.status).toBe("prepared");
    expect(senderCalls).toBe(0);
    expect(await db.select().from(aiUsage)).toHaveLength(0);
  });

  it("keeps unknown submission outcomes from becoming blind retries", async () => {
    const ctx = await prepared("candidate");
    await db.update(applications).set({ status: "sending" }).where(eq(applications.id, ctx.application.id));
    expect(await sendApplication(ctx.application.id)).toBe("unconfirmed");
    expect(await sendApplication(ctx.application.id)).toBe("skipped");
    await expect(retryApplication(ctx.userId, ctx.application.id)).rejects.toMatchObject({ code: "invalid_transition" });
    expect(senderCalls).toBe(0);
  });
  it("rechecks private visibility for queued sends and instant alerts even in legacy mode", async () => {
    const ctx = await prepared("candidate");
    const scheduled = await scheduleSend(ctx.application, await getSettings(ctx.userId), "candidate");
    const [other] = await db.insert(users).values({ email: "different-owner@example.com" }).returning();
    await db.update(vacancies).set({ ownerUserId: other!.id }).where(eq(vacancies.id, ctx.vacancyId));
    config.CANDIDATE_ASSESSMENT_MODE = "legacy";
    expect(await sendApplication(scheduled.id, new Date(scheduled.sendAt!.getTime() + 1000))).toBe("skipped");
    await expect(scheduleSend(ctx.application, await getSettings(ctx.userId), "candidate")).rejects.toMatchObject({ code: "not_found" });
    await db.update(matches).set({ score: 100, decision: "none" }).where(eq(matches.id, ctx.matchId));
    expect(await sendMatchAlert(ctx.matchId)).toBe(false);
    expect(senderCalls).toBe(0);
  });
});
