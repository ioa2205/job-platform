/**
 * The hiring day (HIRING_PLAN.md H8) under /api/v1/employer/companies/:companyId:
 *
 * - `GET /today`: what needs the member now, the assistant's line, the cards in order, live vacancies, this week
 *   against last week and (owners and recruiters, from 2 members) team activity;
 * - `GET /reports` and `GET /reports/:week`: the weekly reports (numbers only; `latest` for the newest).
 *
 * Registered inside `employerRoutes`, so the EMPLOYER_SIDE flag and sign-in come first; every route checks membership
 * with `companyAccess`, and every query is limited to the company. Opening these pages never calls a model.
 */
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { COMPANY_ROLES } from "../../db/schema.js";
import { ApiError } from "../../http/errors.js";
import { currentUser } from "../../http/security.js";
import { companyAccess, DECIDING_ROLES } from "./access.js";
import { listReports, readReport } from "./reports.js";
import { SubmissionRowOut } from "./submission-routes.js";
import { CARD_KINDS, LINE_CODES, today } from "./today.js";

const CompanyParams = z.object({ companyId: z.uuid() });
const ReportParams = z.object({
  companyId: z.uuid(),
  week: z.union([z.literal("latest"), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]),
});

const Format = z.enum(["online", "in_person", "phone"]);
const Totals = z.object({
  opened: z.number().int(),
  applied: z.number().int(),
  answered: z.number().int(),
  interviews: z.number().int(),
  offers: z.number().int(),
  hires: z.number().int(),
});
const Numbers = Totals.extend({
  // Null below 10, rounded down (principle 7).
  suggestedTo: z.number().int().nullable(),
  // Null below 5 answered.
  medianAnswerDays: z.number().int().nullable(),
});

const TodayOut = z.object({
  line: z.object({ code: z.enum(LINE_CODES), count: z.number().int() }),
  // The cards with something in them, the most useful first (the line's card leads).
  cards: z.array(z.enum(CARD_KINDS)),
  newApplicants: z.object({
    count: z.number().int(),
    best: z.number().int(),
    first: z.array(SubmissionRowOut),
    reviewPostingId: z.uuid().nullable(),
  }),
  waiting: z.object({
    count: z.number().int(),
    oldest: z
      .object({
        submissionId: z.uuid(),
        fullName: z.string().nullable(),
        title: z.string(),
        source: z.enum(["platform", "added"]),
        days: z.number().int(),
      })
      .nullable(),
  }),
  interviews: z.array(
    z.object({
      inviteId: z.uuid(),
      submissionId: z.uuid(),
      fullName: z.string().nullable(),
      title: z.string(),
      startsAt: z.string(),
      durationMinutes: z.number().int(),
      format: Format,
      location: z.string().nullable(),
      meetingUrl: z.string().nullable(),
      day: z.enum(["today", "tomorrow"]),
    }),
  ),
  nextInterview: z.object({ submissionId: z.uuid(), startsAt: z.string(), fullName: z.string().nullable() }).nullable(),
  feedback: z.object({
    count: z.number().int(),
    items: z.array(
      z.object({ inviteId: z.uuid(), submissionId: z.uuid(), fullName: z.string().nullable(), title: z.string(), startsAt: z.string() }),
    ),
  }),
  offers: z.object({
    waiting: z.number().int(),
    answeredCount: z.number().int(),
    answered: z.array(
      z.object({
        offerId: z.uuid(),
        submissionId: z.uuid(),
        fullName: z.string().nullable(),
        title: z.string(),
        status: z.enum(["accepted", "discuss"]),
        respondedAt: z.string().nullable(),
      }),
    ),
  }),
  closingSoon: z.array(z.object({ postingId: z.uuid(), title: z.string().nullable(), expiresAt: z.string(), waiting: z.number().int() })),
  drafts: z.object({
    count: z.number().int(),
    items: z.array(z.object({ postingId: z.uuid(), title: z.string().nullable(), updatedAt: z.string() })),
  }),
  setup: z.object({
    verification: z.enum(["unverified", "pending", "verified", "rejected"]),
    verificationAsked: z.boolean(),
    firstVacancy: z.boolean(),
  }),
  vacancies: z.array(
    z.object({
      postingId: z.uuid(),
      title: z.string().nullable(),
      applicants: z.number().int(),
      new: z.number().int(),
      waiting: z.number().int(),
      daysLeft: z.number().int().nullable(),
    }),
  ),
  week: z.object({ current: Totals, previous: Totals }),
  team: z
    .array(
      z.object({
        userId: z.uuid(),
        name: z.string().nullable(),
        role: z.enum(COMPANY_ROLES),
        shortlisted: z.number().int(),
        rejected: z.number().int(),
        invited: z.number().int(),
        offered: z.number().int(),
      }),
    )
    .nullable(),
});

const Suggestion = z.object({
  code: z.enum(["pay_below_market", "no_applicants", "slow_answers"]),
  postingId: z.uuid().nullable(),
  title: z.string().nullable(),
  days: z.number().int().nullable(),
});

const ReportOut = z.object({
  week: z.string(),
  createdAt: z.string(),
  from: z.string(),
  to: z.string(),
  // Share of the last 90 days' platform applicants who heard back (null below 10); median days to that answer (null
  // below 5 answered). D19.
  company: z.object({ answerRate: z.number().min(0).max(1).nullable(), replyDays: z.number().int().nullable() }),
  vacancies: z.array(z.object({ postingId: z.uuid(), title: z.string().nullable(), current: Numbers, previous: Numbers })),
  totals: z.object({ current: Totals, previous: Totals }),
  suggestions: z.array(Suggestion),
});

export const todayRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    "/companies/:companyId/today",
    {
      schema: {
        tags: ["employer"],
        description:
          "What needs the member now (HIRING_PLAN.md H8): new applicants (count and the first 5 in the Overview order), " +
          "people waiting more than 3 days (count and the oldest), interviews today and tomorrow, agreed interviews that " +
          "ended without feedback, offers waiting and answered, vacancies closing within 3 days, drafts untouched for 2 " +
          "days, the setup state, live vacancies with counts, the last 7 days against the 7 before, and team activity " +
          "for owners and recruiters once there are 2 members. `line` is the assistant's one sentence (the first rule " +
          "that applies) and `cards` the order of the cards, the line's card first. Never calls a model.",
        params: CompanyParams,
        response: { 200: TodayOut },
      },
    },
    async (request, reply) => {
      const { company, role } = await companyAccess(request, request.params.companyId, { roles: DECIDING_ROLES });
      reply.header("cache-control", "private, no-store");
      return today(company, { userId: currentUser(request).id, role });
    },
  );

  app.get(
    "/companies/:companyId/reports",
    {
      schema: {
        tags: ["employer"],
        description: "The company's weekly reports, newest first (the week's Monday and when it was made), at most 26.",
        params: CompanyParams,
        response: { 200: z.object({ items: z.array(z.object({ week: z.string(), createdAt: z.string() })) }) },
      },
    },
    async (request, reply) => {
      const { company } = await companyAccess(request, request.params.companyId, { roles: DECIDING_ROLES });
      reply.header("cache-control", "private, no-store");
      const rows = await listReports(company.id);
      return { items: rows.map((r) => ({ week: r.week, createdAt: r.createdAt.toISOString() })) };
    },
  );

  app.get(
    "/companies/:companyId/reports/:week",
    {
      schema: {
        tags: ["employer"],
        description:
          "One weekly report (`latest` for the newest): per vacancy, this week and the week before (suggested to, opened, " +
          "applied, answered, median days to answer, interviews, offers, hires), the company's answer rate and reply time " +
          "over 90 days, and up to 3 suggestions. Numbers only. 404 `no_report` when there is none.",
        params: ReportParams,
        response: { 200: ReportOut },
      },
    },
    async (request, reply) => {
      const { company } = await companyAccess(request, request.params.companyId, { roles: DECIDING_ROLES });
      reply.header("cache-control", "private, no-store");
      const report = await readReport(company.id, request.params.week);
      if (!report) throw new ApiError(404, "no_report", "There is no report for this week yet");
      return report;
    },
  );
};
