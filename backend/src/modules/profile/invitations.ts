/**
 * The candidate's control over invitations from employers they applied to (HIRING_PLAN.md H10 step 4, decision D7):
 * one global setting (on by default) and "Don't invite me again" per company. Every route works on the signed-in
 * person's own rows only; an invitation that is not theirs is 404.
 */
import { and, asc, eq } from "drizzle-orm";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { db } from "../../db/client.js";
import { companies, invitationOptOuts, preferences, vacancyInvitations } from "../../db/schema.js";
import { ApiError } from "../../http/errors.js";
import { currentUser, requireUser } from "../../http/security.js";
import { recordEvent } from "../events/service.js";

const Settings = z.object({
  // Employers I applied to may invite me to new vacancies.
  allowed: z.boolean(),
  // Companies I asked not to invite me again.
  optedOut: z.array(z.object({ companyId: z.uuid(), name: z.string() })),
});

async function settingsOf(userId: string) {
  const [prefs, rows] = await Promise.all([
    db.query.preferences.findFirst({ where: eq(preferences.userId, userId), columns: { employerInvitations: true } }),
    db
      .select({ companyId: invitationOptOuts.companyId, name: companies.name })
      .from(invitationOptOuts)
      .innerJoin(companies, eq(companies.id, invitationOptOuts.companyId))
      .where(eq(invitationOptOuts.userId, userId))
      .orderBy(asc(companies.name)),
  ]);
  return { allowed: prefs?.employerInvitations ?? true, optedOut: rows };
}

export async function invitationsForExport(userId: string) {
  const [received, optedOut] = await Promise.all([
    db
      .select({
        id: vacancyInvitations.id,
        company: companies.name,
        postingId: vacancyInvitations.postingId,
        createdAt: vacancyInvitations.createdAt,
      })
      .from(vacancyInvitations)
      .innerJoin(companies, eq(companies.id, vacancyInvitations.companyId))
      .where(eq(vacancyInvitations.userId, userId)),
    db
      .select({ company: companies.name, createdAt: invitationOptOuts.createdAt })
      .from(invitationOptOuts)
      .innerJoin(companies, eq(companies.id, invitationOptOuts.companyId))
      .where(eq(invitationOptOuts.userId, userId)),
  ]);
  return { received, optedOut };
}

export const invitationRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook("preHandler", requireUser);

  app.get(
    "/invitations/settings",
    {
      schema: {
        tags: ["profile"],
        description: "Whether employers you applied to may invite you, and the companies you stopped.",
        response: { 200: Settings },
      },
    },
    async (request) => settingsOf(currentUser(request).id),
  );

  app.put(
    "/invitations/settings",
    {
      config: { rateLimit: { max: 60, timeWindow: "1 hour" } },
      schema: {
        tags: ["profile"],
        description: "Turns invitations from employers you applied to on or off. Nothing else in your preferences changes.",
        body: z.object({ allowed: z.boolean() }),
        response: { 200: Settings },
      },
    },
    async (request) => {
      const user = currentUser(request);
      const allowed = request.body.allowed;
      await db
        .insert(preferences)
        .values({ userId: user.id, employerInvitations: allowed })
        .onConflictDoUpdate({ target: preferences.userId, set: { employerInvitations: allowed, updatedAt: new Date() } });
      await recordEvent({ userId: user.id, actor: "candidate", type: "invitations.updated", data: { allowed } });
      return settingsOf(user.id);
    },
  );

  app.post(
    "/invitations/:id/opt-out",
    {
      config: { rateLimit: { max: 60, timeWindow: "1 hour" } },
      schema: {
        tags: ["profile"],
        description: "\"Don't invite me again (this company)\" from an invitation you received. 404 for anyone else's.",
        params: z.object({ id: z.uuid() }),
        response: { 200: Settings },
      },
    },
    async (request) => {
      const user = currentUser(request);
      const [invitation] = await db
        .select({ companyId: vacancyInvitations.companyId })
        .from(vacancyInvitations)
        .where(and(eq(vacancyInvitations.id, request.params.id), eq(vacancyInvitations.userId, user.id)));
      if (!invitation) throw new ApiError(404, "not_found", "Invitation not found");
      await db.insert(invitationOptOuts).values({ userId: user.id, companyId: invitation.companyId }).onConflictDoNothing();
      await recordEvent({
        userId: user.id,
        actor: "candidate",
        type: "invitations.company_stopped",
        data: { companyId: invitation.companyId },
      });
      return settingsOf(user.id);
    },
  );

  app.delete(
    "/invitations/opt-outs/:companyId",
    {
      config: { rateLimit: { max: 60, timeWindow: "1 hour" } },
      schema: {
        tags: ["profile"],
        description: "Lets a company you stopped invite you again.",
        params: z.object({ companyId: z.uuid() }),
        response: { 200: Settings },
      },
    },
    async (request) => {
      const user = currentUser(request);
      await db
        .delete(invitationOptOuts)
        .where(and(eq(invitationOptOuts.userId, user.id), eq(invitationOptOuts.companyId, request.params.companyId)));
      return settingsOf(user.id);
    },
  );
};
