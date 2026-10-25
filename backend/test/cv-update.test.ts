import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { db, sqlClient } from "../src/db/client.js";
import { aiUsage, answers, applications, documents, facts, preferences, users, vacancies } from "../src/db/schema.js";
import { stopQueue } from "../src/jobs/queue.js";
import { processDocument } from "../src/modules/profile/cv.js";
import { cvChanges } from "../src/modules/profile/cv-update.js";
import { putFile } from "../src/lib/storage.js";
import { Client, newApp, resetDb } from "./helpers.js";
import { signedIn } from "./fixtures.js";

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

async function setup(email = "cv-update@example.com") {
  const c = await signedIn(app, email);
  const id = (await c.req("GET", "/api/v1/auth/me")).body.user.id as string;
  await db.update(users).set({ onboardingStep: "done" }).where(eq(users.id, id));
  const [old] = await db
    .insert(documents)
    .values({
      userId: id,
      kind: "cv_original",
      filename: "old.pdf",
      mimeType: "application/pdf",
      sizeBytes: 100,
      storageKey: "generated-old",
      status: "processed",
      createdAt: new Date("2026-01-01T00:00:00Z"),
    })
    .returning();
  const [doc] = await db
    .insert(documents)
    .values({
      userId: id,
      kind: "cv_original",
      filename: "new.pdf",
      mimeType: "application/pdf",
      sizeBytes: 100,
      storageKey: "generated-new",
      status: "processed",
      createdAt: new Date(),
      analysis: { factCount: 4, extractedBy: "generated-fixture", questions: [] },
    })
    .returning();
  const [headline, skill, manual, retained] = await db
    .insert(facts)
    .values([
      {
        userId: id,
        documentId: old!.id,
        kind: "headline" as const,
        text: "Frontend developer",
        source: "cv" as const,
        status: "confirmed" as const,
        data: {},
      },
      {
        userId: id,
        documentId: old!.id,
        kind: "skill" as const,
        text: "TypeScript",
        source: "cv" as const,
        status: "confirmed" as const,
        data: { name: "TypeScript" },
      },
      {
        userId: id,
        kind: "summary" as const,
        text: "I wrote this introduction myself.",
        source: "candidate" as const,
        status: "confirmed" as const,
        data: {},
      },
      {
        userId: id,
        documentId: old!.id,
        kind: "project" as const,
        text: "Earlier confirmed project",
        source: "cv" as const,
        status: "confirmed" as const,
        data: { title: "Earlier confirmed project", url: "https://example.com/earlier" },
      },
    ])
    .returning();
  const incoming = await db
    .insert(facts)
    .values(
      [
        {
          userId: id,
          documentId: doc!.id,
          kind: "headline" as const,
          text: "Senior frontend developer",
          source: "cv" as const,
          status: "suggested" as const,
          data: {},
        },
        {
          userId: id,
          documentId: doc!.id,
          kind: "skill" as const,
          text: "TypeScript",
          source: "cv" as const,
          status: "suggested" as const,
          data: { name: "TypeScript" },
        },
        {
          userId: id,
          documentId: doc!.id,
          kind: "summary" as const,
          text: "The introduction from my new CV.",
          source: "cv" as const,
          status: "suggested" as const,
          data: {},
        },
        {
          userId: id,
          documentId: doc!.id,
          kind: "project" as const,
          text: "New planner\nBuilt an accessible planning tool.",
          source: "cv" as const,
          status: "suggested" as const,
          data: {
            title: "New planner",
            url: "https://github.com/aziza/planner?ref=cv#demo",
            description: "Built an accessible planning tool.",
          },
        },
      ].map((entry, index) => ({ ...entry, sortOrder: index })),
    )
    .returning();
  const url = `/api/v1/profile/documents/${doc!.id}/changes`;
  return { c, id, doc: doc!, old: old!, headline: headline!, skill: skill!, manual: manual!, retained: retained!, incoming, url };
}

describe("reviewed CV profile updates", () => {
  it("previews additions, updates, duplicates and protected manual details without changing confirmed facts", async () => {
    const s = await setup();
    const before = await db
      .select()
      .from(facts)
      .where(and(eq(facts.userId, s.id), eq(facts.status, "confirmed")));
    const r = await s.c.req("GET", s.url);
    expect(r.status).toBe(200);
    expect(r.body.changes.map((change: any) => [change.change, change.selected])).toEqual([
      ["update", true],
      ["unchanged", false],
      ["update", false],
      ["add", true],
    ]);
    expect(r.body.retained.map((fact: any) => fact.id)).toContain(s.retained.id);
    expect(
      await db
        .select()
        .from(facts)
        .where(and(eq(facts.userId, s.id), eq(facts.status, "confirmed"))),
    ).toEqual(before);
    expect(await db.select().from(aiUsage)).toEqual([]);
  });
  it("applies one reviewed batch atomically with stable IDs, preserving manual/omitted facts and application snapshots", async () => {
    const s = await setup();
    await db.insert(preferences).values({ userId: s.id, targetRoles: ["Frontend developer"], salaryMin: 9000000 });
    await db.insert(answers).values({ userId: s.id, questionKey: "notice", question: "Notice period?", answer: "Two weeks" });
    const [job] = await db
      .insert(vacancies)
      .values({ title: "Engineer", fingerprint: "cv-update-snapshot", searchText: "engineer" })
      .returning();
    const [saved] = await db
      .insert(applications)
      .values({
        userId: s.id,
        vacancyId: job!.id,
        channel: "telegram",
        target: "fixture_recruiter",
        status: "prepared",
        language: "en",
        materials: {
          cv: {
            fullName: "Candidate",
            headline: "Frontend developer",
            contacts: [],
            summary: null,
            experience: [],
            education: [],
            skills: [],
            languages: [],
            certificates: [],
          },
          message: { subject: null, body: "Saved before the update." },
          answers: [],
          editedByCandidate: false,
        },
      })
      .returning();
    const review = (await s.c.req("GET", s.url)).body;
    const acceptedIds = review.changes.filter((change: any) => change.selected).map((change: any) => change.incoming.id);
    const r = await s.c.req("POST", s.url, { revision: review.revision, acceptedIds });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ added: 1, updated: 1, unchanged: 1, skipped: 1 });
    const profile = (await s.c.req("GET", "/api/v1/profile")).body;
    expect(profile.facts.find((fact: any) => fact.id === s.headline.id)?.text).toBe("Senior frontend developer");
    expect(profile.facts.find((fact: any) => fact.id === s.manual.id)?.text).toBe(s.manual.text);
    expect(profile.facts.some((fact: any) => fact.id === s.retained.id)).toBe(true);
    expect(profile.facts.filter((fact: any) => fact.kind === "skill")).toHaveLength(1);
    expect(profile.facts.filter((fact: any) => fact.status === "suggested")).toHaveLength(0);
    expect((await db.query.applications.findFirst({ where: eq(applications.id, saved!.id) }))?.materials).toEqual(saved!.materials);
    expect((await db.query.preferences.findFirst({ where: eq(preferences.userId, s.id) }))?.salaryMin).toBe(9000000);
    expect((await db.query.answers.findFirst({ where: eq(answers.userId, s.id) }))?.answer).toBe("Two weeks");
    expect((await s.c.req("GET", "/api/v1/auth/me")).body.user.onboardingStep).toBe("done");
    expect((await s.c.req("GET", s.url)).body.applied).toMatchObject({ added: 1, updated: 1 });
    expect(
      (await s.c.req("GET", "/api/v1/profile/cv-preview")).body.cv.projects.some((project: any) => project.url === s.incoming[3]!.data.url),
    ).toBe(true);
    expect(await db.select().from(aiUsage)).toEqual([]);
  });
  it("permits an explicit manual-detail replacement and a review with every change unchecked", async () => {
    const s = await setup();
    const review = (await s.c.req("GET", s.url)).body;
    const manualChange = review.changes.find((change: any) => change.current?.id === s.manual.id);
    expect(manualChange.selected).toBe(false);
    expect((await s.c.req("POST", s.url, { revision: review.revision, acceptedIds: [manualChange.incoming.id] })).status).toBe(200);
    expect((await db.query.facts.findFirst({ where: eq(facts.id, s.manual.id) }))?.text).toBe(s.incoming[2]!.text);
    const second = await setup("unchecked@example.com");
    const next = (await second.c.req("GET", second.url)).body;
    expect((await second.c.req("POST", second.url, { revision: next.revision, acceptedIds: [] })).body).toMatchObject({
      added: 0,
      updated: 0,
    });
    expect((await db.query.facts.findFirst({ where: eq(facts.id, second.headline.id) }))?.text).toBe("Frontend developer");
  });
  it("retries an identical apply safely and rejects a different selection after completion", async () => {
    const s = await setup();
    const review = (await s.c.req("GET", s.url)).body;
    const body = { revision: review.revision, acceptedIds: [s.incoming[0]!.id, s.incoming[3]!.id] };
    const first = await s.c.req("POST", s.url, body);
    const second = await s.c.req("POST", s.url, body);
    expect(second.status).toBe(200);
    expect(second.body).toEqual(first.body);
    expect((await s.c.req("POST", s.url, { ...body, acceptedIds: [] })).status).toBe(409);
  });
  it("rejects stale reviews and unreviewed fact IDs without partially applying changes", async () => {
    const s = await setup();
    const review = (await s.c.req("GET", s.url)).body;
    expect((await s.c.req("POST", s.url, { revision: review.revision, acceptedIds: [randomUUID()] })).status).toBe(409);
    await db.update(facts).set({ text: "Edited in another tab", updatedAt: new Date() }).where(eq(facts.id, s.manual.id));
    const r = await s.c.req("POST", s.url, { revision: review.revision, acceptedIds: [s.incoming[0]!.id] });
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe("cv_update_stale");
    expect((await db.query.facts.findFirst({ where: eq(facts.id, s.headline.id) }))?.text).toBe("Frontend developer");
  });
  it("protects document ownership, latest-document selection and processing status", async () => {
    const s = await setup();
    const other = await signedIn(app, "other-cv@example.com");
    const review = (await s.c.req("GET", s.url)).body;
    expect((await other.req("GET", s.url)).status).toBe(404);
    expect((await other.req("POST", s.url, { revision: review.revision, acceptedIds: [] })).status).toBe(404);
    expect((await new Client(app).req("GET", s.url)).status).toBe(401);
    expect((await s.c.req("GET", `/api/v1/profile/documents/${s.old.id}/changes`)).status).toBe(409);
    await db.update(documents).set({ status: "processing" }).where(eq(documents.id, s.doc.id));
    expect((await s.c.req("GET", s.url)).body.error.code).toBe("cv_not_ready");
  });
  it("keeps exact duplicates singular, ambiguous identities unchecked, and known values when the new CV is incomplete", () => {
    const base = {
      id: randomUUID(),
      userId: randomUUID(),
      kind: "project" as const,
      text: "Planner",
      data: { title: "Planner", url: "https://example.com/planner", description: "Confirmed contribution" },
      source: "cv" as const,
      status: "confirmed" as const,
      documentId: null,
      sortOrder: 0,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const incoming = { ...base, id: randomUUID(), status: "suggested" as const, data: { title: "Planner", url: null, description: null } };
    const [same] = cvChanges([incoming, { ...incoming, id: randomUUID() }], [base]);
    expect(same?.change).toBe("unchanged");
    expect(same?.incoming.data.url).toBe(base.data.url);
    const [changedLink] = cvChanges(
      [{ ...incoming, data: { ...incoming.data, url: "https://example.com/new-planner?ref=cv#demo" } }],
      [base],
    );
    expect(changedLink).toMatchObject({
      change: "update",
      incoming: { data: { url: "https://example.com/new-planner?ref=cv#demo", description: "Confirmed contribution" } },
    });
    expect(cvChanges([incoming, { ...incoming, id: randomUUID() }], [base])).toHaveLength(1);
    const [ambiguous] = cvChanges(
      [{ ...incoming, text: "Planner\nNew description" }],
      [base, { ...base, id: randomUUID(), text: "Another planner entry" }],
    );
    expect(ambiguous).toMatchObject({ change: "add", selected: false, ambiguous: true, current: null });
  });
  it("does not publish an older extraction over a newer upload, and processing preserves confirmed facts", async () => {
    const s = await setup();
    const content = Buffer.from(
      "Developer — Example (2020 – 2026)\nSkills: JavaScript, TypeScript, React.\nMaintained user interfaces and tested web applications.",
    );
    await db
      .update(documents)
      .set({ status: "uploaded", mimeType: "text/plain", storageKey: await putFile(content) })
      .where(eq(documents.id, s.old.id));
    await processDocument(s.old.id);
    expect((await db.query.documents.findFirst({ where: eq(documents.id, s.old.id) }))?.status).toBe("processed");
    expect(
      await db
        .select()
        .from(facts)
        .where(and(eq(facts.documentId, s.doc.id), eq(facts.status, "suggested"))),
    ).toHaveLength(4);
    expect((await db.query.facts.findFirst({ where: eq(facts.id, s.headline.id) }))?.text).toBe("Frontend developer");
    await db
      .update(documents)
      .set({ status: "uploaded", mimeType: "text/plain", storageKey: await putFile(content) })
      .where(eq(documents.id, s.doc.id));
    await processDocument(s.doc.id);
    expect((await db.query.facts.findFirst({ where: eq(facts.id, s.headline.id) }))?.text).toBe("Frontend developer");
    expect(
      await db
        .select()
        .from(facts)
        .where(and(eq(facts.documentId, s.doc.id), eq(facts.status, "suggested"))),
    ).not.toHaveLength(0);
    expect((await s.c.req("GET", s.url)).status).toBe(200);
  });
});
