/**
 * Candidates report a vacancy (EMPLOYER_ADMIN_PLAN.md M4 step 2). One report per account and vacancy; reporting again
 * updates it (and reopens it if an admin already decided). Admins see reports grouped by vacancy and never learn
 * who reported (`modules/admin/safety.ts`).
 *
 * The only automatic step: when three different accounts have open reports saying the vacancy asks for money, its
 * scam score is raised to the hide threshold, so the existing matching rules hide it until an admin decides.
 */
import { and, desc, eq, gt, inArray, ne, sql } from "drizzle-orm";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { db } from "../../db/client.js";
import { events, vacancies, vacancyReports, type VacancyReportReason } from "../../db/schema.js";
import { ApiError, notFound } from "../../http/errors.js";
import { currentUser, requireUser } from "../../http/security.js";
import { SCAM_HIDE_THRESHOLD } from "../../lib/scam.js";
import { notifyAdminsOfReview } from "../admin/review-alerts.js";
import { recordEvent } from "../events/service.js";
import { visibleVacancy } from "./visibility.js";

export const REPORT_REASONS = [
  "asks_for_money",
  "fake_or_misleading",
  "closed",
  "duplicate",
  "offensive",
  "other",
] as const satisfies readonly VacancyReportReason[];

export const REPORTS_PER_DAY = 10;
/** Different accounts reporting "asks for money" before the vacancy is hidden automatically. */
export const MONEY_REPORTS_TO_HIDE = 3;

const HIDDEN_EVENT = "vacancy.report_hidden";
const UNHIDDEN_EVENT = "vacancy.report_unhidden";

const ReportOut = z.object({
  reason: z.enum(REPORT_REASONS),
  details: z.string().nullable(),
  status: z.enum(["open", "resolved"]),
  createdAt: z.string(),
  updatedAt: z.string(),
});

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Raises the scam score once three accounts say "asks for money". Runs under the vacancy's row lock. */
async function hideAfterMoneyReports(tx: Tx, vacancyId: string, scamScore: number): Promise<boolean> {
  if (scamScore >= SCAM_HIDE_THRESHOLD) return false;
  const [row] = await tx
    .select({ n: sql<number>`count(distinct ${vacancyReports.userId})::int` })
    .from(vacancyReports)
    .where(and(eq(vacancyReports.vacancyId, vacancyId), eq(vacancyReports.status, "open"), eq(vacancyReports.reason, "asks_for_money")));
  if ((row?.n ?? 0) < MONEY_REPORTS_TO_HIDE) return false;
  await tx.update(vacancies).set({ scamScore: SCAM_HIDE_THRESHOLD }).where(eq(vacancies.id, vacancyId));
  await tx.insert(events).values({
    userId: null,
    actor: "system",
    type: HIDDEN_EVENT,
    entityType: "vacancy",
    entityId: vacancyId,
    data: { previousScore: scamScore },
  });
  return true;
}

/**
 * Undoes the automatic hiding when an admin keeps the vacancy: the score goes back to what the rules gave it.
 * Does nothing when the vacancy was not hidden by reports, or was already restored.
 */
export async function unhideAfterReports(tx: Tx, vacancyId: string): Promise<boolean> {
  const [last] = await tx
    .select({ type: events.type, data: events.data })
    .from(events)
    .where(and(eq(events.entityType, "vacancy"), eq(events.entityId, vacancyId), inArray(events.type, [HIDDEN_EVENT, UNHIDDEN_EVENT])))
    .orderBy(desc(events.createdAt), desc(events.id))
    .limit(1);
  if (last?.type !== HIDDEN_EVENT) return false;
  const previous = Number((last.data as { previousScore?: unknown } | null)?.previousScore ?? 0);
  await tx
    .update(vacancies)
    .set({ scamScore: Number.isFinite(previous) ? previous : 0 })
    .where(eq(vacancies.id, vacancyId));
  await tx.insert(events).values({ userId: null, actor: "system", type: UNHIDDEN_EVENT, entityType: "vacancy", entityId: vacancyId });
  return true;
}

export const reportRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook("preHandler", requireUser);

  app.post(
    "/vacancies/:id/report",
    {
      schema: {
        tags: ["feed"],
        description:
          "Report a vacancy you can see. One report per account and vacancy (sending again updates it); at most 10 a day. " +
          "Admins see the reason and details, never who reported.",
        params: z.object({ id: z.uuid() }),
        body: z.object({ reason: z.enum(REPORT_REASONS), details: z.string().trim().max(500).optional() }),
        response: { 200: z.object({ report: ReportOut }) },
      },
    },
    async (request) => {
      const user = currentUser(request);
      const { reason } = request.body;
      const details = request.body.details || null;
      const now = new Date();

      const result = await db.transaction(async (tx) => {
        // One reporter at a time per account, so ten parallel requests cannot pass the daily limit together.
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`vacancy_report:${user.id}`}))`);
        const [vacancy] = await tx
          .select({ id: vacancies.id, scamScore: vacancies.scamScore })
          .from(vacancies)
          .where(and(eq(vacancies.id, request.params.id), ne(vacancies.status, "removed"), visibleVacancy(user.id)))
          .for("update");
        if (!vacancy) throw notFound("Vacancy");
        const [today] = await tx
          .select({ n: sql<number>`count(*)::int` })
          .from(vacancyReports)
          .where(and(eq(vacancyReports.userId, user.id), gt(vacancyReports.updatedAt, new Date(now.getTime() - 86_400_000))));
        if ((today?.n ?? 0) >= REPORTS_PER_DAY) {
          throw new ApiError(429, "rate_limited", "You have sent many reports today. Try again tomorrow.");
        }
        const [report] = await tx
          .insert(vacancyReports)
          .values({ vacancyId: vacancy.id, userId: user.id, reason, details, updatedAt: now })
          .onConflictDoUpdate({
            target: [vacancyReports.vacancyId, vacancyReports.userId],
            set: { reason, details, status: "open", resolution: null, resolvedBy: null, resolvedAt: null, updatedAt: now },
          })
          .returning();
        const hidden = await hideAfterMoneyReports(tx, vacancy.id, vacancy.scamScore);
        return { report: report!, hidden };
      });

      // The reason code only, and no vacancy id: the person's history must not tell an admin what they reported.
      await recordEvent({ userId: user.id, actor: "candidate", type: "vacancy.reported", data: { reason } });
      await notifyAdminsOfReview("report");
      const r = result.report;
      return {
        report: {
          reason: r.reason,
          details: r.details,
          status: r.status,
          createdAt: r.createdAt.toISOString(),
          updatedAt: r.updatedAt.toISOString(),
        },
      };
    },
  );
};
