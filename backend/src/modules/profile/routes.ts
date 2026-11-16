import { and, desc, eq, inArray } from "drizzle-orm";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { config } from "../../config.js";
import { db } from "../../db/client.js";
import { documents, facts, preferences, users } from "../../db/schema.js";
import { ApiError, badRequest, notFound } from "../../http/errors.js";
import { currentUser, requireUser } from "../../http/security.js";
import { enqueue } from "../../jobs/queue.js";
import { putFile, sniffFileType } from "../../lib/storage.js";
import { recordEvent } from "../events/service.js";
import { reviewProfile } from "./review.js";
import { ContactsBody, saveContacts } from "./contacts.js";
import { Cv, CvTemplate } from "../applications/cv-schema.js";
import { confirmedFacts, cvFromFacts } from "../applications/materials.js";
import { renderCvPdf } from "../applications/pdf.js";
import { restoreSourceProjectLinks } from "./cv-source-links.js";
import { applyCvUpdate, reviewCvUpdate } from "./cv-update.js";
import { invalidateProfile } from "../matching/service.js";
import { requestCatalogueRefresh } from "../matching/catalogue.js";

const FactKind = z.enum([
  "experience",
  "project",
  "volunteering",
  "education",
  "skill",
  "language",
  "certificate",
  "achievement",
  "summary",
  "headline",
  "location",
  "contact",
  "other",
]);

const FactOut = z.object({
  id: z.uuid(),
  kind: FactKind,
  text: z.string(),
  data: z.record(z.string(), z.unknown()),
  source: z.enum(["cv", "candidate", "answer"]),
  status: z.enum(["suggested", "confirmed", "rejected"]),
  createdAt: z.string(),
});

const DocumentOut = z.object({
  id: z.uuid(),
  filename: z.string(),
  mimeType: z.string(),
  status: z.enum(["uploaded", "processing", "processed", "failed"]),
  error: z.string().nullable(),
  questions: z.array(z.string()),
  factCount: z.number().nullable(),
  createdAt: z.string(),
});

const CvUpdateResult = z.object({
  added: z.number(),
  updated: z.number(),
  unchanged: z.number(),
  skipped: z.number(),
  appliedAt: z.string(),
});
const CvUpdateReview = z.object({
  document: DocumentOut,
  revision: z.string(),
  applied: CvUpdateResult.nullable(),
  retained: z.array(FactOut),
  changes: z.array(
    z.object({
      incoming: FactOut,
      current: FactOut.nullable(),
      change: z.enum(["add", "update", "unchanged"]),
      selected: z.boolean(),
      ambiguous: z.boolean(),
    }),
  ),
});

const Short = z.string().trim().min(1).max(100);
const PreferencesBody = z.object({
  targetRoles: z.array(Short).max(10),
  salaryMin: z.number().int().min(0).max(10_000_000_000).nullable(),
  salaryCurrency: z.enum(["UZS", "USD", "EUR", "RUB"]),
  salaryPeriod: z.enum(["month", "hour", "day", "week", "year", "project"]),
  salaryGross: z.boolean().nullable().optional(),
  hardRules: z
    .object({
      salary: z.boolean().optional(),
      location: z.boolean().optional(),
      workFormat: z.boolean().optional(),
      schedule: z.boolean().optional(),
      noNightShifts: z.boolean().optional(),
      literalExclusions: z.array(Short).max(20).optional(),
    })
    .nullable()
    .optional(),
  locations: z.array(Short).max(10),
  workFormats: z.array(z.enum(["office", "remote", "hybrid"])).max(3),
  schedules: z.array(z.enum(["full_time", "part_time", "shift", "flexible"])).max(4),
  dealBreakers: z.array(Short).max(20),
  blockedCompanies: z.array(Short).max(20),
  alertMinScore: z.number().int().min(40).max(100),
  instantAlerts: z.boolean(),
  digestHour: z.number().int().min(0).max(23).nullable(),
});

/** Structured details of a profile entry. Real entries are well under 1 KB; the cap keeps one account small. */
export const FACT_DATA_MAX_BYTES = 16 * 1024;
/** True when objects/arrays nest deeper than `limit` (iterative, so hostile input cannot overflow the stack). */
function nestedDeeperThan(value: unknown, limit: number): boolean {
  const stack: Array<[unknown, number]> = [[value, 0]];
  while (stack.length) {
    const [item, level] = stack.pop()!;
    if (!item || typeof item !== "object") continue;
    if (level >= limit) return true;
    for (const child of Object.values(item)) stack.push([child, level + 1]);
  }
  return false;
}
const FactData = z.record(z.string(), z.unknown()).superRefine((data, ctx) => {
  // Depth first: it is iterative, and it keeps JSON.stringify away from hostile nesting.
  if (nestedDeeperThan(data, 6)) ctx.addIssue({ code: "custom", message: "Entry details are nested too deeply" });
  else if (Buffer.byteLength(JSON.stringify(data)) > FACT_DATA_MAX_BYTES)
    ctx.addIssue({ code: "custom", message: "Entry details are too large" });
});

type FactRow = typeof facts.$inferSelect;
type DocRow = typeof documents.$inferSelect;

const factOut = (f: FactRow) => ({
  id: f.id,
  kind: f.kind,
  text: f.text,
  data: f.data,
  source: f.source,
  status: f.status,
  createdAt: f.createdAt.toISOString(),
});
const docOut = (d: DocRow) => ({
  id: d.id,
  filename: d.filename,
  mimeType: d.mimeType,
  status: d.status,
  error: d.error,
  questions: d.analysis?.questions ?? [],
  factCount: d.analysis?.factCount ?? null,
  createdAt: d.createdAt.toISOString(),
});

const DEFAULT_PREFERENCES: z.infer<typeof PreferencesBody> = {
  targetRoles: [],
  salaryMin: null,
  salaryCurrency: "UZS",
  salaryPeriod: "month",
  salaryGross: null,
  hardRules: {},
  locations: [],
  workFormats: [],
  schedules: [],
  dealBreakers: [],
  blockedCompanies: [],
  alertMinScore: 75,
  instantAlerts: true,
  digestHour: 9,
};

/** Invalidate derived inputs immediately and request a durable, coalesced background refresh. */
const rematch = (userId: string) => {
  invalidateProfile(userId);
  return requestCatalogueRefresh(userId);
};

async function ownFact(userId: string, id: string): Promise<FactRow> {
  const f = await db.query.facts.findFirst({ where: and(eq(facts.id, id), eq(facts.userId, userId)) });
  if (!f) throw notFound("Fact");
  return f;
}

async function storeDocument(userId: string, filename: string, mimeType: string, data: Buffer): Promise<DocRow> {
  const storageKey = await putFile(data);
  const [doc] = await db
    .insert(documents)
    .values({ userId, kind: "cv_original", filename: filename.slice(0, 200), mimeType, sizeBytes: data.length, storageKey })
    .returning();
  await enqueue("process-document", { documentId: doc!.id });
  await recordEvent({ userId, actor: "candidate", type: "cv.uploaded", entityType: "document", entityId: doc!.id });
  return doc!;
}

export const profileRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook("preHandler", requireUser);

  const profileCv = async (user: ReturnType<typeof currentUser>) => ({
    cv: await restoreSourceProjectLinks(
      user.id,
      cvFromFacts(
        await confirmedFacts(user.id),
        { name: user.displayName, locale: user.locale },
        { title: "", company: null, skills: [], requirements: [], responsibilities: [], description: "", postLanguage: null },
        user.locale,
      ),
    ),
    language: user.locale,
  });
  app.get(
    "/profile/cv-preview",
    { schema: { tags: ["profile"], response: { 200: z.object({ cv: Cv, language: z.enum(["uz", "ru", "en"]) }) } } },
    async (request) => profileCv(currentUser(request)),
  );
  app.get(
    "/profile/cv.pdf",
    {
      config: { rateLimit: { max: 60, timeWindow: "1 hour" } },
      schema: {
        tags: ["profile"],
        querystring: z.object({ template: CvTemplate.default("ats") }),
        description: "Download current confirmed profile facts as an ATS, Modern or Classic PDF. Designs do not change content.",
      },
    },
    async (request, reply) => {
      const { cv, language } = await profileCv(currentUser(request));
      return reply
        .type("application/pdf")
        .header("Cache-Control", "private, no-store")
        .header("Content-Disposition", `attachment; filename=CV_${request.query.template}.pdf`)
        .send(await renderCvPdf(cv, language, request.query.template));
    },
  );

  app.put(
    "/profile/contacts",
    {
      schema: {
        tags: ["profile"],
        description: "Save the contact details and professional links included in newly generated CVs. Does not change login credentials.",
        body: ContactsBody,
        response: { 200: z.object({ facts: z.array(FactOut) }) },
      },
    },
    async (request) => {
      const user = currentUser(request);
      const saved = await saveContacts(user.id, request.body.contacts);
      await recordEvent({ userId: user.id, actor: "candidate", type: "profile.contacts_updated" });
      return { facts: saved.map(factOut) };
    },
  );

  app.get(
    "/profile/review",
    {
      schema: {
        tags: ["profile"],
        description:
          "CV quality review of the confirmed profile: a 0–100 score and suggestions as codes (add_summary, experience_add_results, explain_gap, …), some pointing at a fact to edit.",
        response: {
          200: z.object({
            score: z.number(),
            items: z.array(
              z.object({
                code: z.string(),
                severity: z.enum(["important", "suggestion"]),
                factId: z.string().optional(),
                params: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
              }),
            ),
          }),
        },
      },
    },
    async (request) => reviewProfile(currentUser(request).id),
  );

  app.get(
    "/profile",
    {
      schema: {
        tags: ["profile"],
        response: { 200: z.object({ facts: z.array(FactOut), preferences: PreferencesBody, documents: z.array(DocumentOut) }) },
      },
    },
    async (request) => {
      const user = currentUser(request);
      const [factRows, prefs, docs] = await Promise.all([
        db.select().from(facts).where(eq(facts.userId, user.id)).orderBy(facts.sortOrder, facts.createdAt),
        db.query.preferences.findFirst({ where: eq(preferences.userId, user.id) }),
        db.select().from(documents).where(eq(documents.userId, user.id)).orderBy(desc(documents.createdAt)).limit(5),
      ]);
      const { userId: _u, updatedAt: _t, ...p } = prefs ?? { userId: "", updatedAt: new Date(), ...DEFAULT_PREFERENCES };
      return { facts: factRows.filter((f) => f.status !== "rejected").map(factOut), preferences: p, documents: docs.map(docOut) };
    },
  );

  app.post(
    "/profile/cv",
    {
      config: { rateLimit: { max: 10, timeWindow: "1 hour" } },
      schema: {
        tags: ["profile"],
        consumes: ["multipart/form-data"],
        description: "Upload a CV (PDF, DOCX, JPG, PNG, WEBP).",
        response: { 202: z.object({ document: DocumentOut }) },
      },
    },
    async (request, reply) => {
      const user = currentUser(request);
      const file = await request.file();
      if (!file) throw badRequest("Attach a file");
      let data: Buffer;
      try {
        data = await file.toBuffer();
      } catch {
        throw new ApiError(413, "file_too_large", `The file must be smaller than ${config.MAX_UPLOAD_MB} MB`);
      }
      // Trust the file's content, not its name or declared type.
      const mimeType = sniffFileType(data);
      if (!mimeType) throw new ApiError(415, "unsupported_file", "Upload a PDF, Word (.docx) or image file");
      const doc = await storeDocument(user.id, file.filename || "cv", mimeType, data);
      return reply.status(202).send({ document: docOut(doc) });
    },
  );

  app.post(
    "/profile/cv-text",
    {
      config: { rateLimit: { max: 10, timeWindow: "1 hour" } },
      schema: {
        tags: ["profile"],
        body: z.object({ text: z.string().trim().min(50).max(50_000) }),
        response: { 202: z.object({ document: DocumentOut }) },
      },
    },
    async (request, reply) => {
      const doc = await storeDocument(currentUser(request).id, "cv.txt", "text/plain", Buffer.from(request.body.text, "utf8"));
      return reply.status(202).send({ document: docOut(doc) });
    },
  );

  app.get(
    "/profile/documents/:id",
    { schema: { tags: ["profile"], params: z.object({ id: z.uuid() }), response: { 200: z.object({ document: DocumentOut }) } } },
    async (request) => {
      const doc = await db.query.documents.findFirst({
        where: and(eq(documents.id, request.params.id), eq(documents.userId, currentUser(request).id)),
      });
      if (!doc) throw notFound("Document");
      return { document: docOut(doc) };
    },
  );

  app.get(
    "/profile/documents/:id/changes",
    { schema: { tags: ["profile"], params: z.object({ id: z.uuid() }), response: { 200: CvUpdateReview } } },
    async (request) => {
      const review = await reviewCvUpdate(currentUser(request).id, request.params.id);
      return {
        document: docOut(review.doc),
        revision: review.revision,
        applied: review.applied,
        retained: review.retained.map(factOut),
        changes: review.changes.map((change) => ({
          ...change,
          incoming: factOut(change.incoming),
          current: change.current ? factOut(change.current) : null,
        })),
      };
    },
  );
  app.post(
    "/profile/documents/:id/changes",
    {
      schema: {
        tags: ["profile"],
        params: z.object({ id: z.uuid() }),
        body: z.object({ revision: z.string().regex(/^[a-f0-9]{64}$/), acceptedIds: z.array(z.uuid()).max(1000) }),
        response: { 200: CvUpdateResult },
      },
    },
    async (request) => {
      const user = currentUser(request);
      const result = await applyCvUpdate(user.id, request.params.id, request.body.revision, request.body.acceptedIds);
      await recordEvent({
        userId: user.id,
        actor: "candidate",
        type: "profile.cv_updated",
        entityType: "document",
        entityId: request.params.id,
        data: { added: result.added, updated: result.updated, skipped: result.skipped },
      });
      await rematch(user.id);
      return result;
    },
  );

  app.post(
    "/profile/facts",
    {
      schema: {
        tags: ["profile"],
        body: z.object({ kind: FactKind, text: z.string().trim().min(1).max(4000), data: FactData.optional() }),
        response: { 201: z.object({ fact: FactOut }) },
      },
    },
    async (request, reply) => {
      const user = currentUser(request);
      const count = await db.$count(facts, eq(facts.userId, user.id));
      if (count >= 300) throw badRequest("Too many profile entries");
      const [fact] = await db
        .insert(facts)
        .values({
          userId: user.id,
          kind: request.body.kind,
          text: request.body.text,
          data: request.body.data ?? {},
          source: "candidate",
          status: "confirmed",
          sortOrder: count,
        })
        .returning();
      await rematch(user.id);
      return reply.status(201).send({ fact: factOut(fact!) });
    },
  );

  app.patch(
    "/profile/facts/:id",
    {
      schema: {
        tags: ["profile"],
        params: z.object({ id: z.uuid() }),
        body: z.object({
          text: z.string().trim().min(1).max(4000).optional(),
          data: FactData.optional(),
          status: z.enum(["confirmed", "rejected"]).optional(),
        }),
        response: { 200: z.object({ fact: FactOut }) },
      },
    },
    async (request) => {
      const user = currentUser(request);
      await ownFact(user.id, request.params.id);
      const { text, data, status } = request.body;
      // Editing a suggestion means the candidate has checked it.
      const [fact] = await db
        .update(facts)
        .set({ ...(text ? { text } : {}), ...(data ? { data } : {}), status: status ?? "confirmed", updatedAt: new Date() })
        .where(eq(facts.id, request.params.id))
        .returning();
      await rematch(user.id);
      return { fact: factOut(fact!) };
    },
  );

  app.delete("/profile/facts/:id", { schema: { tags: ["profile"], params: z.object({ id: z.uuid() }) } }, async (request, reply) => {
    const user = currentUser(request);
    await ownFact(user.id, request.params.id);
    await db.delete(facts).where(eq(facts.id, request.params.id));
    await rematch(user.id);
    return reply.status(204).send();
  });

  app.post(
    "/profile/facts/confirm",
    {
      schema: {
        tags: ["profile"],
        description: "Confirms the given suggested facts, or all of them when no ids are sent. Moves onboarding to preferences.",
        body: z.object({ ids: z.array(z.uuid()).max(300).optional() }),
        response: { 200: z.object({ confirmed: z.number() }) },
      },
    },
    async (request) => {
      const user = currentUser(request);
      const where = request.body.ids?.length
        ? and(eq(facts.userId, user.id), eq(facts.status, "suggested"), inArray(facts.id, request.body.ids))
        : and(eq(facts.userId, user.id), eq(facts.status, "suggested"));
      const updated = await db.update(facts).set({ status: "confirmed", updatedAt: new Date() }).where(where).returning({ id: facts.id });
      if (user.onboardingStep === "facts" || user.onboardingStep === "cv") {
        await db.update(users).set({ onboardingStep: "preferences", updatedAt: new Date() }).where(eq(users.id, user.id));
      }
      await recordEvent({ userId: user.id, actor: "candidate", type: "facts.confirmed", data: { count: updated.length } });
      await rematch(user.id);
      return { confirmed: updated.length };
    },
  );

  app.put(
    "/profile/preferences",
    {
      schema: {
        tags: ["profile"],
        body: PreferencesBody,
        response: { 200: z.object({ preferences: PreferencesBody, onboardingStep: z.string() }) },
      },
    },
    async (request) => {
      const user = currentUser(request);
      const body = request.body;
      await db
        .insert(preferences)
        .values({ userId: user.id, ...body })
        .onConflictDoUpdate({ target: preferences.userId, set: { ...body, updatedAt: new Date() } });
      let step = user.onboardingStep;
      if (step !== "done") {
        step = "done";
        await db.update(users).set({ onboardingStep: "done", updatedAt: new Date() }).where(eq(users.id, user.id));
        await recordEvent({ userId: user.id, actor: "candidate", type: "onboarding.completed" });
      }
      await recordEvent({ userId: user.id, actor: "candidate", type: "preferences.updated" });
      await rematch(user.id);
      return { preferences: body, onboardingStep: step };
    },
  );
};
