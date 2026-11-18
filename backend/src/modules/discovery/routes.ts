import { and, asc, eq, sql } from "drizzle-orm";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { config } from "../../config.js";
import { employerSideEnabled } from "../employers/flag.js";
import { db } from "../../db/client.js";
import { preferences, savedSearches, users } from "../../db/schema.js";
import { ApiError, notFound } from "../../http/errors.js";
import { currentUser, requireUser } from "../../http/security.js";
import { UserOut } from "../auth/schemas.js";
import { recordEvent } from "../events/service.js";
import { FeedFilters } from "../feed/filters.js";
import { ensureCatalogue } from "../matching/catalogue.js";
import { invalidateProfile } from "../matching/service.js";
import { accountOut } from "../employers/service.js";

const SearchBody = z.object({ name: z.string().trim().min(1).max(80), filters: FeedFilters }).strict();
const SearchOut = SearchBody.extend({ id: z.uuid(), createdAt: z.string() });
const out = (s: typeof savedSearches.$inferSelect) => ({
  id: s.id,
  name: s.name,
  filters: FeedFilters.parse(s.filters),
  createdAt: s.createdAt.toISOString(),
});
export const discoveryRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook("preHandler", requireUser);
  const Draft = z.object({ targetRole: z.string().trim().max(100).optional(), location: z.string().trim().max(100).optional() }).strict();
  app.get(
    "/discovery/draft",
    { schema: { tags: ["profile"], response: { 200: z.object({ draft: Draft.nullable() }) } } },
    async (request) => ({ draft: currentUser(request).discoveryDraft }),
  );
  app.put(
    "/discovery/draft",
    { schema: { tags: ["profile"], body: Draft, response: { 200: z.object({ saved: z.boolean() }) } } },
    async (request) => {
      await db
        .update(users)
        .set({ discoveryDraft: request.body })
        .where(and(eq(users.id, currentUser(request).id), eq(users.discoveryReady, false)));
      return { saved: true };
    },
  );
  app.post(
    "/discovery/setup",
    {
      schema: {
        tags: ["profile"],
        body: z
          .object({
            targetRole: z.string().trim().min(2).max(100),
            location: z.string().trim().max(100).optional(),
            workFormat: z.enum(["office", "remote", "hybrid"]).optional(),
          })
          .strict(),
        response: { 200: z.object({ user: UserOut }) },
      },
    },
    async (request) => {
      const user = currentUser(request);
      const body = request.body;
      const existing = await db.query.preferences.findFirst({ where: eq(preferences.userId, user.id) });
      // Only the explicitly supplied preferences change. Mailbox, autonomy, alerts and CV steps are untouched.
      const patch = {
        targetRoles: existing?.targetRoles.length ? existing.targetRoles : [body.targetRole],
        ...(body.location !== undefined ? { locations: body.location ? [body.location] : [] } : {}),
        ...(body.workFormat ? { workFormats: [body.workFormat] } : {}),
      };
      await db
        .insert(preferences)
        .values({ userId: user.id, hardRules: {}, ...patch })
        .onConflictDoUpdate({ target: preferences.userId, set: { ...patch, updatedAt: new Date() } });
      const [updated] = await db
        .update(users)
        .set({ discoveryReady: true, discoveryDraft: null, updatedAt: new Date() })
        .where(eq(users.id, user.id))
        .returning();
      invalidateProfile(user.id);
      await ensureCatalogue(user.id);
      await recordEvent({ userId: user.id, actor: "candidate", type: "discovery.setup_completed" });
      return { user: await accountOut(updated!) };
    },
  );
  app.get(
    "/saved-searches",
    { schema: { tags: ["feed"], response: { 200: z.object({ items: z.array(SearchOut) }) } } },
    async (request) => ({
      items: (
        await db
          .select()
          .from(savedSearches)
          .where(eq(savedSearches.userId, currentUser(request).id))
          .orderBy(asc(savedSearches.createdAt), asc(savedSearches.id))
      ).map(out),
    }),
  );
  app.post("/saved-searches", { schema: { tags: ["feed"], body: SearchBody, response: { 201: SearchOut } } }, async (request, reply) => {
    const userId = currentUser(request).id;
    const row = await db.transaction(async (tx) => {
      await tx.select().from(users).where(eq(users.id, userId)).for("update");
      const [count] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(savedSearches)
        .where(eq(savedSearches.userId, userId));
      if ((count?.n ?? 0) >= 50) throw new ApiError(409, "saved_search_limit", "You can save up to 50 searches");
      return (
        await tx
          .insert(savedSearches)
          .values({ userId, ...request.body })
          .returning()
      )[0]!;
    });
    await recordEvent({ userId, actor: "candidate", type: "discovery.search_saved", entityType: "saved_search", entityId: row.id });
    return reply.status(201).send(out(row));
  });
  app.patch(
    "/saved-searches/:id",
    { schema: { tags: ["feed"], params: z.object({ id: z.uuid() }), body: SearchBody, response: { 200: SearchOut } } },
    async (request) => {
      const [row] = await db
        .update(savedSearches)
        .set({ ...request.body, updatedAt: new Date() })
        .where(and(eq(savedSearches.id, request.params.id), eq(savedSearches.userId, currentUser(request).id)))
        .returning();
      if (!row) throw notFound("Saved search");
      return out(row);
    },
  );
  app.delete(
    "/saved-searches/:id",
    { schema: { tags: ["feed"], params: z.object({ id: z.uuid() }), response: { 200: z.object({ deleted: z.boolean() }) } } },
    async (request) => {
      const rows = await db
        .delete(savedSearches)
        .where(and(eq(savedSearches.id, request.params.id), eq(savedSearches.userId, currentUser(request).id)))
        .returning();
      if (!rows.length) throw notFound("Saved search");
      return { deleted: true };
    },
  );
};

export const capabilityRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    "/capabilities",
    {
      schema: {
        tags: ["service"],
        response: {
          200: z.object({
            emailConfigured: z.boolean(),
            assessmentMode: z.string(),
            channels: z.array(
              z.object({ channel: z.string(), capability: z.enum(["direct", "connection_required", "handoff", "unavailable"]) }),
            ),
            dataUse: z.object({
              aiConfigured: z.boolean(),
              encryptedStorageConfigured: z.boolean(),
              legalReview: z.literal("unverified"),
              operator: z.null(),
              support: z.null(),
            }),
          }),
        },
      },
    },
    async (request) => ({
      emailConfigured: !!config.GOOGLE_CLIENT_ID && !!config.GOOGLE_CLIENT_SECRET,
      assessmentMode: config.CANDIDATE_ASSESSMENT_MODE,
      // `platform` (direct: delivered on the platform, nothing to connect) exists only while the employer side is on.
      channels: [...(employerSideEnabled(request.auth?.user) ? ["platform"] : []), "email", "telegram", "hh", "form", "url", "phone"].map(
        (channel) => ({
          channel,
          capability:
            channel === "platform"
              ? ("direct" as const)
              : channel === "email"
                ? config.GOOGLE_CLIENT_ID && config.GOOGLE_CLIENT_SECRET
                  ? ("connection_required" as const)
                  : ("unavailable" as const)
                : ("handoff" as const),
        }),
      ),
      dataUse: {
        aiConfigured:
          config.AI_PROVIDER !== "none" &&
          !!(config.GEMINI_API_KEY || config.OPENAI_API_KEY || config.ANTHROPIC_API_KEY || config.CUSTOM_AI_BASE_URL),
        encryptedStorageConfigured: Buffer.from(config.DATA_ENCRYPTION_KEY, "base64").length === 32,
        legalReview: "unverified" as const,
        operator: null,
        support: null,
      },
    }),
  );
};
