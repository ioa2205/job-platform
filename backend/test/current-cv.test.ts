import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, sqlClient } from "../src/db/client.js";
import { applications, documents, facts, matches } from "../src/db/schema.js";
import type { App } from "../src/http/server.js";
import { stopQueue } from "../src/jobs/queue.js";
import { failCurrentCv, prepareCurrentCv } from "../src/modules/applications/current-cv.js";
import { prepareApplication } from "../src/modules/applications/service.js";
import { sendApplication } from "../src/modules/applications/sending.js";
import { registerSender, unregisterSender } from "../src/modules/applications/senders.js";
import { matchUser } from "../src/modules/matching/service.js";
import { readDocument } from "../src/modules/profile/cv.js";
import { addVacancy, candidateWithMatch, EMAIL_VACANCY, signedIn } from "./fixtures.js";
import { Client, newApp, resetDb } from "./helpers.js";

let app: App;
let sends = 0;
beforeAll(async () => {
  app = await newApp();
});
beforeEach(async () => {
  await resetDb();
  sends = 0;
  registerSender({
    channel: "email",
    available: async () => ({ ok: true }),
    send: async () => {
      sends++;
      return { ok: true, evidence: { kind: "email_sent", details: "fake-current-cv" } };
    },
  });
});
afterAll(async () => {
  unregisterSender("email");
  await app.close();
  await stopQueue();
  await sqlClient.end();
});

async function prepared() {
  const fixture = await candidateWithMatch(app);
  const result = await fixture.c.req("POST", `/api/v1/matches/${fixture.matchId}/applications`, { channel: "email" });
  expect(result.status).toBe(202);
  const id = result.body.application.id as string;
  await prepareApplication(id);
  return { ...fixture, id };
}
const detail = async (c: Client, id: string) => (await c.req("GET", `/api/v1/applications/${id}`)).body.application;
async function addSummary(c: Client, text = "Current confirmed career introduction.") {
  const response = await c.req("POST", "/api/v1/profile/facts", { kind: "summary", text });
  expect(response.status).toBe(201);
  return response.body.fact.id as string;
}
const pdf = (c: Client, url: string) => app.inject({ method: "GET", url, headers: { cookie: c.cookie } });

describe("current profile CVs", () => {
  it("uses accepted newer-CV changes while an unreviewed upload cannot stale or replace the profile", async () => {
    const { c, id, userId } = await prepared();
    const [document] = await db
      .insert(documents)
      .values({
        userId,
        kind: "cv_original",
        filename: "updated.pdf",
        mimeType: "application/pdf",
        sizeBytes: 100,
        storageKey: "generated-current-cv-fixture",
        status: "processed",
        analysis: { questions: [], extractedBy: "fixture", factCount: 1 },
      })
      .returning();
    const [incoming] = await db
      .insert(facts)
      .values({
        userId,
        documentId: document!.id,
        kind: "summary",
        source: "cv",
        status: "suggested",
        text: "Accepted introduction from the updated CV.",
      })
      .returning();
    expect((await detail(c, id)).profileChanged).toBe(false);
    expect((await c.req("GET", "/api/v1/profile/cv-preview")).body.cv.summary).toBeNull();
    const review = await c.req("GET", `/api/v1/profile/documents/${document!.id}/changes`);
    expect(review.status).toBe(200);
    const applied = await c.req("POST", `/api/v1/profile/documents/${document!.id}/changes`, {
      revision: review.body.revision,
      acceptedIds: [incoming!.id],
    });
    expect(applied.status).toBe(200);
    expect((await detail(c, id)).profileChanged).toBe(true);
    expect((await c.req("POST", `/api/v1/applications/${id}/regenerate`, {})).status).toBe(202);
    await prepareApplication(id);
    expect((await detail(c, id)).materials.cv.summary.text).toBe("Accepted introduction from the updated CV.");
    expect((await c.req("GET", "/api/v1/profile/cv-preview")).body.cv.summary.text).toBe("Accepted introduction from the updated CV.");
  });
  it("exports current confirmed content in all three designs, omitting pending and rejected details", async () => {
    const { c, userId } = await candidateWithMatch(app);
    await addSummary(c);
    await db.insert(facts).values([
      { userId, kind: "summary", text: "UNCONFIRMED_OLD_CV", source: "cv", status: "suggested" },
      { userId, kind: "skill", text: "REJECTED_INFORMATION", source: "cv", status: "rejected" },
    ]);
    for (const template of ["ats", "modern", "classic"]) {
      const exported = await pdf(c, `/api/v1/profile/cv.pdf?template=${template}`);
      expect(exported.statusCode).toBe(200);
      expect(exported.headers["cache-control"]).toBe("private, no-store");
      expect(exported.headers["content-disposition"]).toContain(template);
      const read = await readDocument(exported.rawPayload, "application/pdf");
      expect(read.text).toContain("Current confirmed career introduction.");
      expect(read.text).not.toContain("UNCONFIRMED_OLD_CV");
      expect(read.text).not.toContain("REJECTED_INFORMATION");
    }
    expect((await c.req("GET", "/api/v1/profile/cv.pdf?template=untrusted")).status).toBe(400);
    expect((await new Client(app).req("GET", "/api/v1/profile/cv.pdf?template=modern")).status).toBe(401);
  });

  it("refreshes an old unedited draft on Apply and checks the latest confirmed data before approval", async () => {
    const { c, id, matchId } = await prepared();
    const original = await detail(c, id);
    expect(original.profileChanged).toBe(false);
    await addSummary(c);
    expect((await detail(c, id)).profileChanged).toBe(true);
    const refused = await c.req("POST", `/api/v1/applications/${id}/approve`);
    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe("profile_changed");
    expect((await pdf(c, `/api/v1/applications/${id}/cv.pdf`)).statusCode).toBe(409);
    const applied = await c.req("POST", `/api/v1/matches/${matchId}/applications`, {});
    expect(applied.status).toBe(202);
    expect(applied.body.created).toBe(false);
    expect(applied.body.application.id).toBe(id);
    expect(applied.body.application.status).toBe("preparing");
    await prepareApplication(id);
    const updated = await detail(c, id);
    expect(updated.materials.cv.summary.text).toBe("Current confirmed career introduction.");
    expect(updated.profileChanged).toBe(false);
    expect(updated.materials.profileRevision).not.toBe(original.materials.profileRevision);
    expect((await c.req("POST", `/api/v1/applications/${id}/approve`)).status).toBe(202);
    expect(sends).toBe(0);
  });

  it("preserves candidate wording until explicit regeneration, including legacy drafts", async () => {
    const { c, id, matchId, userId } = await prepared();
    await c.req("PATCH", `/api/v1/applications/${id}`, { message: { subject: null, body: "My carefully edited wording." } });
    await addSummary(c);
    const again = await c.req("POST", `/api/v1/matches/${matchId}/applications`, {});
    expect(again.status).toBe(200);
    expect(again.body.application.materials.message.body).toBe("My carefully edited wording.");
    expect(again.body.application.status).toBe("prepared");
    expect((await detail(c, id)).profileChanged).toBe(true);
    expect((await c.req("POST", `/api/v1/applications/${id}/regenerate`, {})).status).toBe(202);
    await prepareApplication(id);
    expect((await detail(c, id)).profileChanged).toBe(false);
    const row = (await db.query.applications.findFirst({ where: eq(applications.id, id) }))!;
    const legacy = { ...row.materials! };
    delete legacy.profileRevision;
    await db
      .update(applications)
      .set({ materials: legacy })
      .where(and(eq(applications.id, id), eq(applications.userId, userId)));
    expect((await detail(c, id)).profileChanged).toBe(true);
    expect((await c.req("POST", `/api/v1/applications/${id}/approve`)).body.error.code).toBe("profile_changed");
  });

  it("stops an approved stale CV after a profile edit during the undo window", async () => {
    const { c, id } = await prepared();
    expect((await c.req("POST", `/api/v1/applications/${id}/approve`)).status).toBe(202);
    await addSummary(c);
    expect(await sendApplication(id, new Date(Date.now() + 60 * 60_000))).toBe("skipped");
    expect(sends).toBe(0);
    const cancelled = await detail(c, id);
    expect(cancelled.status).toBe("prepared");
    expect(cancelled.sendAt).toBeNull();
    expect(cancelled.profileChanged).toBe(true);
  });

  it("prepares an updated CV for a past application without replacing its sent materials or evidence", async () => {
    const { c, id, matchId } = await prepared();
    expect((await c.req("POST", `/api/v1/applications/${id}/sent`)).status).toBe(200);
    const original = await detail(c, id);
    await addSummary(c);
    const [a, b] = await Promise.all([
      c.req("POST", `/api/v1/applications/${id}/refresh-cv`),
      c.req("POST", `/api/v1/applications/${id}/refresh-cv`),
    ]);
    expect(a.status).toBe(202);
    expect(b.status).toBe(202);
    const requestId = a.body.application.materials.currentCv.requestId;
    expect(b.body.application.materials.currentCv.requestId).toBe(requestId);
    expect((await pdf(c, `/api/v1/applications/${id}/cv.pdf?version=current`)).statusCode).toBe(400);
    await prepareCurrentCv(id, requestId);
    const updated = await detail(c, id);
    expect(updated.status).toBe("submitted");
    expect(updated.evidence).toEqual(original.evidence);
    expect(updated.submittedAt).toBe(original.submittedAt);
    expect(updated.materials.cv).toEqual(original.materials.cv);
    expect(updated.materials.message).toEqual(original.materials.message);
    expect(updated.materials.currentCv.cv.summary.text).toBe("Current confirmed career introduction.");
    for (const template of ["ats", "modern", "classic"]) {
      const response = await pdf(c, `/api/v1/applications/${id}/cv.pdf?version=current&template=${template}`);
      expect(response.statusCode).toBe(200);
      expect((await readDocument(response.rawPayload, "application/pdf")).text).toContain("Current confirmed career introduction.");
    }
    const sentPdf = await pdf(c, `/api/v1/applications/${id}/cv.pdf`);
    expect((await readDocument(sentPdf.rawPayload, "application/pdf")).text).not.toContain("Current confirmed career introduction.");
    expect((await c.req("POST", `/api/v1/matches/${matchId}/applications`, {})).body.application.status).toBe("submitted");
    expect((await c.req("POST", `/api/v1/applications/${id}/refresh-cv`)).body.application.materials.currentCv.requestId).toBe(requestId);
    expect(sends).toBe(0);
  });

  it("uses current facts for a new vacancy at an earlier employer and retains repeat confirmation", async () => {
    const { c, id, userId } = await prepared();
    await c.req("POST", `/api/v1/applications/${id}/sent`);
    await addSummary(c, "Updated professional summary for my next role.");
    const [vacancyId] = await addVacancy(EMAIL_VACANCY.replace("Lavozim: Buxgalter", "Lavozim: Bosh buxgalter"), "new-role");
    await matchUser(userId);
    const match = (await db.query.matches.findFirst({ where: eq(matches.vacancyId, vacancyId!) }))!;
    expect((await c.req("POST", `/api/v1/matches/${match.id}/applications`, {})).body.error.code).toBe("recent_application_to_employer");
    const created = await c.req("POST", `/api/v1/matches/${match.id}/applications`, { confirmRepeat: true });
    expect(created.status).toBe(202);
    await prepareApplication(created.body.application.id);
    const second = await detail(c, created.body.application.id);
    expect(second.materials.cv.summary.text).toBe("Updated professional summary for my next role.");
    expect(second.profileChanged).toBe(false);
    expect(second.id).not.toBe(id);
  });

  it("rejects private/CSRF access and prevents superseded jobs and failed refreshes from replacing the latest version", async () => {
    const { c, id } = await prepared();
    await c.req("POST", `/api/v1/applications/${id}/sent`);
    const other = await signedIn(app, "other-current@example.com");
    expect((await other.req("POST", `/api/v1/applications/${id}/refresh-cv`)).status).toBe(404);
    expect((await pdf(other, `/api/v1/applications/${id}/cv.pdf?version=current`)).statusCode).toBe(404);
    expect(
      (await app.inject({ method: "POST", url: `/api/v1/applications/${id}/refresh-cv`, headers: { cookie: c.cookie } })).statusCode,
    ).toBe(403);
    const requested = await c.req("POST", `/api/v1/applications/${id}/refresh-cv`);
    const oldRequest = requested.body.application.materials.currentCv.requestId;
    await addSummary(c);
    await prepareCurrentCv(id, oldRequest);
    expect((await detail(c, id)).materials.currentCv).toMatchObject({ status: "failed", error: "profile_changed" });
    const next = (await c.req("POST", `/api/v1/applications/${id}/refresh-cv`)).body.application.materials.currentCv.requestId;
    expect(next).not.toBe(oldRequest);
    await failCurrentCv(id, oldRequest);
    expect((await detail(c, id)).materials.currentCv.status).toBe("preparing");
    await failCurrentCv(id, next);
    expect((await detail(c, id)).materials.currentCv.status).toBe("failed");
    const retry = (await c.req("POST", `/api/v1/applications/${id}/refresh-cv`)).body.application.materials.currentCv.requestId;
    await prepareCurrentCv(id, next);
    await prepareCurrentCv(id, retry);
    expect((await detail(c, id)).materials.currentCv.status).toBe("ready");
    await addSummary(c, "Further confirmed information.");
    expect((await detail(c, id)).currentCvChanged).toBe(true);
    expect((await pdf(c, `/api/v1/applications/${id}/cv.pdf?version=current`)).statusCode).toBe(409);
    expect((await pdf(c, `/api/v1/applications/${id}/cv.pdf?version=original`)).statusCode).toBe(200);
    expect(sends).toBe(0);
  });
});
