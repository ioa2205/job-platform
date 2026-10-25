import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { currentUser, requireUser } from "../../http/security.js";
import { compareOffers, skillGaps, today, weeklyReport } from "./service.js";
import { AssessmentOut } from "../matching/schema.js";

const Note = z.object({ code: z.string(), params: z.record(z.string(), z.union([z.string(), z.number()])).optional() });
const Funnel = z.object({ matched: z.number(), applied: z.number(), responses: z.number(), interviews: z.number() });
const VacancyCard = z.object({
  id: z.uuid(),
  title: z.string(),
  company: z.string().nullable(),
  city: z.string().nullable(),
  workFormat: z.string().nullable(),
  salaryMin: z.number().nullable(),
  salaryMax: z.number().nullable(),
  salaryCurrency: z.string().nullable(),
  salaryPeriod: z.string().nullable(),
});
const Market = z.object({ sample: z.number(), p25: z.number(), median: z.number(), p75: z.number() }).nullable();

export const insightRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook("preHandler", requireUser);

  app.get(
    "/today",
    {
      schema: {
        tags: ["insights"],
        description:
          "The day at a glance: what was collected overnight, prepared applications to review (best first), top undecided matches, what needs the candidate, the next interview and the last 7 days.",
        response: {
          200: z.object({
            name: z.string().nullable(),
            paused: z.boolean(),
            overnight: z.object({
              newVacancies: z.number(),
              newMatches: z.number(),
              leftOut: z.array(z.object({ code: z.string(), count: z.number() })),
            }),
            prepared: z.array(
              z.object({
                applicationId: z.uuid(),
                channel: z.string(),
                language: z.string(),
                answers: z.number(),
                score: z.number().nullable(),
                assessment: AssessmentOut.nullable(),
                reasons: z.array(Note),
                vacancy: VacancyCard,
              }),
            ),
            topMatches: z.array(
              z.object({
                matchId: z.uuid(),
                score: z.number(),
                assessment: AssessmentOut.nullable(),
                level: z.string(),
                reasons: z.array(Note),
                vacancy: VacancyCard,
              }),
            ),
            needsYou: z.object({ toReview: z.number(), scheduled: z.number(), failed: z.number(), unconfirmed: z.number() }),
            nextInterview: z
              .object({
                id: z.uuid(),
                title: z.string(),
                company: z.string().nullable(),
                startsAt: z.string(),
                format: z.string(),
                durationMinutes: z.number(),
                practiced: z.number(),
                questions: z.number(),
              })
              .nullable(),
            last7Days: Funnel,
            unreadNotifications: z.number(),
          }),
        },
      },
    },
    async (request) => today(currentUser(request).id),
  );

  app.get(
    "/reports/weekly",
    {
      schema: {
        tags: ["insights"],
        description:
          "Matched → applied → responses → interviews for the last 7 days and the 7 before, with suggestions as codes (review_matches, low_response_role, learn_skill, follow_up, add_summary).",
        response: { 200: z.object({ from: z.string(), to: z.string(), current: Funnel, previous: Funnel, suggestions: z.array(Note) }) },
      },
    },
    async (request) => weeklyReport(currentUser(request).id),
  );

  app.get(
    "/insights/skill-gaps",
    {
      schema: {
        tags: ["insights"],
        description: "Skills that the candidate's matching jobs (last 30 days) ask for most often and the profile does not show.",
        response: {
          200: z.object({
            jobsConsidered: z.number(),
            items: z.array(z.object({ skill: z.string(), count: z.number(), share: z.number() })),
          }),
        },
      },
    },
    async (request) => skillGaps(currentUser(request).id),
  );

  app.get(
    "/offers",
    {
      schema: {
        tags: ["insights"],
        description:
          "Offers compared with the candidate's minimum and with salaries of similar collected vacancies (monthly so'm), with negotiation points as codes.",
        response: {
          200: z.object({
            minimumMonthlyUzs: z.number().nullable(),
            items: z.array(
              z.object({
                applicationId: z.uuid(),
                title: z.string(),
                company: z.string().nullable(),
                offer: z.record(z.string(), z.unknown()).nullable(),
                monthlyUzs: z.number().nullable(),
                market: Market,
                points: z.array(Note),
              }),
            ),
          }),
        },
      },
    },
    async (request) => compareOffers(currentUser(request).id),
  );
};
