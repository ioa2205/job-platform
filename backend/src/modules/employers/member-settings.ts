/**
 * What each company member hears in Telegram (HIRING_PLAN.md H5 step 1), under
 * /api/v1/employer/companies/:companyId/me/notifications. Settings are per membership: someone in two companies can
 * want every applicant of one and only the brief of the other.
 *
 * - `instant`: applicant cards as they arrive (at most 10 a day, then one summary), plus the morning brief.
 * - `brief`: only the morning brief and the other workspace messages; no applicant cards.
 * - `off`: nothing in Telegram. The in-app inbox always gets everything.
 */
import { and, eq } from "drizzle-orm";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { db } from "../../db/client.js";
import { BRIEF_DAYS, companyMembers, MEMBER_NOTIFY, type BriefDays, type MemberNotify } from "../../db/schema.js";
import { currentUser } from "../../http/security.js";
import type { NotificationKind } from "../notifications/types.js";
import { companyAccess, ALL_ROLES } from "./access.js";

export type MemberSettings = { notify: MemberNotify; briefTime: string; briefDays: BriefDays };

/** Whole hours only: the brief job runs hourly. */
export const BRIEF_TIME = /^([01]\d|2[0-3]):00$/;

/** Kinds that only `instant` members get in Telegram: the applicant cards and the summary after the daily cap. */
const INSTANT_ONLY = new Set<NotificationKind>(["employer_new_applicant", "employer_applicants_waiting"]);

export async function memberSettings(companyId: string, userId: string): Promise<MemberSettings | null> {
  const [row] = await db
    .select({ notify: companyMembers.notify, briefTime: companyMembers.briefTime, briefDays: companyMembers.briefDays })
    .from(companyMembers)
    .where(and(eq(companyMembers.companyId, companyId), eq(companyMembers.userId, userId)))
    .limit(1);
  return row ?? null;
}

/**
 * Whether a workspace notification about this company may reach the member in Telegram. Someone who left the
 * company hears nothing more about it.
 */
export async function telegramAllowed(userId: string, companyId: string, kind: NotificationKind): Promise<boolean> {
  const settings = await memberSettings(companyId, userId);
  if (!settings || settings.notify === "off") return false;
  return !INSTANT_ONLY.has(kind) || settings.notify === "instant";
}

const Settings = z.object({
  notify: z.enum(MEMBER_NOTIFY),
  briefTime: z.string().regex(BRIEF_TIME, "Choose a whole hour, for example 09:00"),
  briefDays: z.enum(BRIEF_DAYS),
});
const CompanyParams = z.object({ companyId: z.uuid() });

export const memberSettingsRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    "/companies/:companyId/me/notifications",
    {
      schema: {
        tags: ["employer"],
        description:
          "What the caller hears in Telegram about this company: every new applicant (instant), only the morning brief, " +
          "or nothing (off); the brief's local hour and days. The in-app inbox always gets everything.",
        params: CompanyParams,
        response: { 200: z.object({ settings: Settings }) },
      },
    },
    async (request) => {
      const { company } = await companyAccess(request, request.params.companyId, { roles: ALL_ROLES });
      return { settings: (await memberSettings(company.id, currentUser(request).id))! };
    },
  );

  app.put(
    "/companies/:companyId/me/notifications",
    {
      config: { rateLimit: { max: 60, timeWindow: "1 hour" } },
      schema: {
        tags: ["employer"],
        description: "Saves the caller's own Telegram settings for this company. Allowed while the company is suspended.",
        params: CompanyParams,
        body: Settings,
        response: { 200: z.object({ settings: Settings }) },
      },
    },
    async (request) => {
      // Personal settings, not a change to the company: no `write` check, so a suspended company's members can quiet it.
      const { company } = await companyAccess(request, request.params.companyId, { roles: ALL_ROLES });
      const userId = currentUser(request).id;
      const [row] = await db
        .update(companyMembers)
        .set(request.body)
        .where(and(eq(companyMembers.companyId, company.id), eq(companyMembers.userId, userId)))
        .returning({ notify: companyMembers.notify, briefTime: companyMembers.briefTime, briefDays: companyMembers.briefDays });
      return { settings: row! };
    },
  );
};
