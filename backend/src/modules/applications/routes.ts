import { and, desc, eq, inArray, sql } from "drizzle-orm";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { latestInvite } from "../employers/invites.js";
import { CandidateInviteOut, candidateInviteOut, CandidateOfferOut, candidateOfferOut } from "./invite-routes.js";
import { candidateOffers } from "../employers/offers.js";
import { db } from "../../db/client.js";
import { applications, submissions, vacancies, type ApplicationStatus } from "../../db/schema.js";
import { ApiError, badRequest } from "../../http/errors.js";
import { currentUser, requireUser } from "../../http/security.js";
import { enqueue } from "../../jobs/queue.js";
import { channelState } from "../assistant/service.js";
import { describeChanges } from "./changes.js";
import { confirmedFacts, currentProfileRevision } from "./materials.js";
import { Cv, CvTemplate } from "./cv-schema.js";
import { requestCurrentCv } from "./current-cv.js";
import { answerQuestions, currentQuestions } from "./questions.js";
import { ANSWER_MAX, MAX_QUESTIONS, QuestionId } from "../employers/questions.js";
import { renderCvPdf } from "./pdf.js";
import { restoreSourceProjectLinks } from "../profile/cv-source-links.js";
import { ALL_REJECTION_REASONS } from "../employers/submissions.js";
import { approveApplication, cvFileName, needsCandidate, retryApplication, SendingError, undoApplication } from "./sending.js";
import {
  ApplicationError,
  createApplication,
  getApplication,
  instructionsFor,
  MANUAL_STATUSES,
  markSent,
  regenerate,
  setStatus,
  updateMaterials,
  type ApplicationRow,
} from "./service.js";

const Channel = z.enum(["platform", "telegram", "email", "phone", "url", "form", "hh"]);
const LanguageChoice = z.enum(["auto", "en", "ru", "uz", "uz_cyrl"]);
const Status = z.enum([
  "preparing",
  "prepared",
  "approved",
  "sending",
  "failed",
  "submitted",
  "submission_unconfirmed",
  "test_recorded",
  "viewed",
  "responded",
  "interview",
  "offer",
  "rejected",
  "no_response",
  "withdrawn",
]);
const Message = z.object({ subject: z.string().max(300).nullable(), body: z.string().max(5000) });
const Materials = z.object({
  cv: Cv,
  message: Message,
  answers: z.array(z.object({ question: z.string(), answer: z.string(), answerId: z.string().nullable() })),
  // HIRING_PLAN.md H9: the employer's questions (platform applications), in the candidate's language, with their
  // answers ("yes"/"no" for yes/no questions; null while unanswered). Nothing is sent while one is unanswered.
  questions: z
    .array(
      z.object({
        id: z.string(),
        type: z.enum(["standard", "yes_no", "text"]),
        key: z.string().nullable(),
        text: z.string(),
        mustBeYes: z.boolean(),
        answer: z.string().nullable(),
        fromSaved: z.boolean(),
      }),
    )
    .optional(),
  editedByCandidate: z.boolean(),
  profileRevision: z.string().optional(),
  currentCv: z
    .object({
      requestId: z.uuid(),
      status: z.enum(["preparing", "ready", "failed"]),
      profileRevision: z.string(),
      requestedAt: z.string(),
      completedAt: z.string().optional(),
      cv: Cv.optional(),
      error: z.string().optional(),
    })
    .optional(),
});

// Where the status came from when the vacancy was posted here (EMPLOYER_ADMIN_PLAN.md M5): the employer's own stage
// and, for a rejection, the reason code. Null for every other application.
const EmployerStatus = z
  .object({
    stage: z.enum(["new", "viewed", "shortlisted", "contacted", "interview", "offer", "hired", "rejected", "withdrawn", "closed"]),
    reason: z.enum(ALL_REJECTION_REASONS).nullable(),
    updatedAt: z.string(),
  })
  .nullable();

/** The employer's side of platform applications, for the tracker. Never the employer's notes. */
async function employerStatuses(applicationIds: string[]) {
  if (!applicationIds.length) return new Map<string, z.infer<typeof EmployerStatus>>();
  const rows = await db
    .select({
      applicationId: submissions.applicationId,
      stage: submissions.stage,
      reason: submissions.rejectionReason,
      updatedAt: submissions.stageChangedAt,
    })
    .from(submissions)
    .where(inArray(submissions.applicationId, applicationIds));
  return new Map(rows.map((r) => [r.applicationId, { stage: r.stage, reason: r.reason, updatedAt: r.updatedAt.toISOString() }]));
}

const ApplicationOut = z.object({
  id: z.uuid(),
  vacancyId: z.uuid(),
  matchId: z.uuid().nullable(),
  channel: Channel,
  target: z.string(),
  status: Status,
  language: z.enum(["uz", "uz_cyrl", "ru", "en"]),
  materials: Materials.nullable(),
  check: z
    .object({ removed: z.array(z.object({ section: z.string(), text: z.string(), reason: z.string() })), checkedAt: z.string() })
    .nullable(),
  generatedBy: z.string().nullable(),
  evidence: z.object({ kind: z.string(), at: z.string(), details: z.string().optional() }).nullable(),
  error: z.string().nullable(),
  origin: z.enum(["candidate", "autopilot"]),
  // End of the undo window for an approved application.
  sendAt: z.string().nullable(),
  submittedAt: z.string().nullable(),
  statusChangedAt: z.string(),
  createdAt: z.string(),
  instructions: z.object({ channel: Channel, target: z.string(), link: z.string().nullable() }),
  allowedStatuses: z.array(Status),
  // Whether "Send" (automatic sending after approval) is possible now, and if not, why.
  automatic: z.object({ available: z.boolean(), reason: z.string().nullable() }).optional(),
  // Always-ask items found in the vacancy (PLAN.md): the candidate handles these personally.
  needsCandidate: z.array(z.string()).optional(),
  profileChanged: z.boolean().optional(),
  currentCvChanged: z.boolean().optional(),
  // What the tailored CV changed from the confirmed profile (detail view only).
  changes: z
    .object({
      summaryTailored: z.boolean(),
      experienceIncluded: z.number(),
      experienceLeftOut: z.array(z.object({ factId: z.string(), title: z.string() })),
      bulletsRewritten: z.number(),
      skillsShown: z.number(),
      skillsLeftOut: z.array(z.string()),
      removedClaims: z.number(),
    })
    .nullable()
    .optional(),
  employer: EmployerStatus.optional(),
  // M6: the newest interview invitation from the employer (detail view, platform applications only).
  invite: CandidateInviteOut.nullable().optional(),
  // H7: the newest job offer from the employer here (detail view, platform applications only).
  employerOffer: CandidateOfferOut.nullable().optional(),
});

const iso = (d: Date | null) => (d ? d.toISOString() : null);

// Statuses the candidate can move to by hand from each state (subset of TRANSITIONS).
function allowedManual(status: ApplicationStatus): ApplicationStatus[] {
  const map: Partial<Record<ApplicationStatus, ApplicationStatus[]>> = {
    prepared: ["withdrawn"],
    failed: ["withdrawn"],
    submitted: ["responded", "interview", "rejected", "no_response", "withdrawn"],
    viewed: ["responded", "interview", "rejected", "no_response", "withdrawn"],
    test_recorded: ["withdrawn"],
    responded: ["interview", "offer", "rejected", "no_response", "withdrawn"],
    interview: ["interview", "offer", "rejected", "withdrawn"],
    offer: ["withdrawn"],
    no_response: ["responded", "interview", "rejected"],
  };
  return map[status] ?? [];
}

const out = (a: ApplicationRow) => ({
  id: a.id,
  vacancyId: a.vacancyId,
  matchId: a.matchId,
  channel: a.channel,
  target: a.target,
  status: a.status,
  language: a.language,
  materials: a.materials,
  check: a.check,
  generatedBy: a.generatedBy,
  evidence: a.evidence,
  error: a.error,
  origin: a.origin,
  sendAt: iso(a.sendAt),
  submittedAt: iso(a.submittedAt),
  statusChangedAt: a.statusChangedAt.toISOString(),
  createdAt: a.createdAt.toISOString(),
  instructions: instructionsFor(a),
  allowedStatuses: allowedManual(a.status),
});

function fail(err: unknown): never {
  if (err instanceof ApplicationError || err instanceof SendingError) throw new ApiError(err.status, err.code, err.message);
  throw err;
}

/** Detail view: adds whether automatic sending is possible and the always-ask items. */
async function detailed(a: ApplicationRow) {
  const [state, vacancy, confirmed, revision, employer, invite, offers, asked] = await Promise.all([
    channelState(a.userId, a.channel),
    db.query.vacancies.findFirst({ where: eq(vacancies.id, a.vacancyId) }),
    a.materials ? confirmedFacts(a.userId) : Promise.resolve([]),
    a.materials ? currentProfileRevision(a.userId) : Promise.resolve(null),
    employerStatuses([a.id]),
    a.channel === "platform" ? latestInvite(a.userId, a.id) : Promise.resolve(null),
    a.channel === "platform" ? candidateOffers(a.userId, { applicationId: a.id }) : Promise.resolve([]),
    // H9: the posting's questions as they are now (shown, not stored; answering or sending stores them).
    a.materials && a.status === "prepared" ? currentQuestions(a) : Promise.resolve(null),
  ]);
  const questions = asked?.questions.length ? { questions: asked.questions } : {};
  return {
    ...out(a),
    ...(a.materials ? { materials: { ...a.materials, ...questions, cv: await restoreSourceProjectLinks(a.userId, a.materials.cv) } } : {}),
    automatic: { available: state.effective >= 2, reason: state.effective >= 2 ? null : (state.lock ?? "level") },
    needsCandidate: vacancy ? needsCandidate(vacancy) : [],
    changes: a.materials ? describeChanges(a.materials, confirmed, a.check) : null,
    profileChanged: !!a.materials && a.materials.profileRevision !== revision,
    currentCvChanged: !!a.materials?.currentCv && a.materials.currentCv.profileRevision !== revision,
    employer: employer.get(a.id) ?? null,
    invite: invite ? candidateInviteOut(invite) : null,
    employerOffer: offers[0] ? candidateOfferOut(offers[0]) : null,
  };
}

const GROUPS: Record<string, ApplicationStatus[]> = {
  active: ["preparing", "prepared", "approved", "sending", "failed", "submission_unconfirmed", "test_recorded"],
  sent: ["submitted", "viewed", "no_response"],
  progress: ["responded", "interview", "offer"],
  closed: ["rejected", "withdrawn"],
};

export const applicationRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook("preHandler", requireUser);

  app.post(
    "/matches/:id/applications",
    {
      config: { rateLimit: { max: 60, timeWindow: "1 hour" } },
      schema: {
        tags: ["applications"],
        description:
          "Start an application for a match: records Apply and prepares a tailored CV and message. Idempotent: returns the existing application for this job.",
        params: z.object({ id: z.uuid() }),
        body: z
          .object({
            channel: Channel.optional(),
            confirmRepeat: z.boolean().optional(),
            confirmRisk: z.boolean().optional(),
            language: LanguageChoice.optional(),
          })
          .default({}),
        response: {
          200: z.object({ application: ApplicationOut, created: z.boolean() }),
          202: z.object({ application: ApplicationOut, created: z.boolean() }),
        },
      },
    },
    async (request, reply) => {
      const user = currentUser(request);
      const { application, created, refreshed } = await createApplication(user.id, request.params.id, request.body).catch(fail);
      if (created || refreshed) await enqueue("prepare-application", { applicationId: application.id });
      return reply.status(created || refreshed ? 202 : 200).send({ application: out(application), created });
    },
  );

  app.get(
    "/applications",
    {
      schema: {
        tags: ["applications"],
        querystring: z.object({
          group: z.enum(["active", "sent", "progress", "closed", "all"]).default("all"),
          limit: z.coerce.number().int().min(1).max(100).default(50),
          offset: z.coerce.number().int().min(0).max(10000).default(0),
        }),
        response: {
          200: z.object({
            items: z.array(
              z.object({
                id: z.uuid(),
                status: Status,
                channel: Channel,
                statusChangedAt: z.string(),
                submittedAt: z.string().nullable(),
                vacancy: z.object({
                  id: z.uuid(),
                  title: z.string(),
                  company: z.string().nullable(),
                  city: z.string().nullable(),
                  status: z.enum(["active", "expired", "removed"]),
                }),
                employer: EmployerStatus,
              }),
            ),
            counts: z.record(z.string(), z.number()),
          }),
        },
      },
    },
    async (request) => {
      const user = currentUser(request);
      const { group, limit, offset } = request.query;
      const where =
        group === "all"
          ? eq(applications.userId, user.id)
          : and(eq(applications.userId, user.id), inArray(applications.status, GROUPS[group]!));
      const rows = await db
        .select({
          app: applications,
          title: vacancies.title,
          company: vacancies.company,
          city: vacancies.city,
          vacancyStatus: vacancies.status,
        })
        .from(applications)
        .innerJoin(vacancies, eq(vacancies.id, applications.vacancyId))
        .where(where)
        .orderBy(desc(applications.statusChangedAt))
        .limit(limit)
        .offset(offset);
      const counts = await db
        .select({ status: applications.status, n: sql<number>`count(*)::int` })
        .from(applications)
        .where(eq(applications.userId, user.id))
        .groupBy(applications.status);
      const employer = await employerStatuses(rows.filter((r) => r.app.channel === "platform").map((r) => r.app.id));
      return {
        items: rows.map((r) => ({
          id: r.app.id,
          status: r.app.status,
          channel: r.app.channel,
          statusChangedAt: r.app.statusChangedAt.toISOString(),
          submittedAt: iso(r.app.submittedAt),
          vacancy: { id: r.app.vacancyId, title: r.title, company: r.company, city: r.city, status: r.vacancyStatus },
          employer: employer.get(r.app.id) ?? null,
        })),
        counts: Object.fromEntries(counts.map((c) => [c.status, c.n])),
      };
    },
  );

  app.get(
    "/applications/:id",
    {
      schema: { tags: ["applications"], params: z.object({ id: z.uuid() }), response: { 200: z.object({ application: ApplicationOut }) } },
    },
    async (request) => ({ application: await detailed(await getApplication(currentUser(request).id, request.params.id).catch(fail)) }),
  );

  app.post(
    "/applications/:id/approve",
    {
      config: { rateLimit: { max: 60, timeWindow: "1 hour" } },
      schema: {
        tags: ["applications"],
        description:
          "Send on approval: the assistant sends the prepared application after the candidate's undo window (sendAt). Only on channels that support automatic sending (see GET /assistant).",
        params: z.object({ id: z.uuid() }),
        response: { 202: z.object({ application: ApplicationOut }) },
      },
    },
    async (request, reply) => {
      const updated = await approveApplication(currentUser(request).id, request.params.id).catch(fail);
      return reply.status(202).send({ application: out(updated) });
    },
  );

  app.post(
    "/applications/:id/undo",
    {
      schema: {
        tags: ["applications"],
        description: "Stops an approved application before it is sent. It goes back to prepared.",
        params: z.object({ id: z.uuid() }),
        response: { 200: z.object({ application: ApplicationOut }) },
      },
    },
    async (request) => ({ application: out(await undoApplication(currentUser(request).id, request.params.id).catch(fail)) }),
  );

  app.post(
    "/applications/:id/retry",
    {
      config: { rateLimit: { max: 20, timeWindow: "1 hour" } },
      schema: {
        tags: ["applications"],
        description: "A failed application goes back to prepared (or is prepared again).",
        params: z.object({ id: z.uuid() }),
        response: { 200: z.object({ application: ApplicationOut }) },
      },
    },
    async (request) => ({ application: out(await retryApplication(currentUser(request).id, request.params.id).catch(fail)) }),
  );

  app.patch(
    "/applications/:id",
    {
      schema: {
        tags: ["applications"],
        description: "Edit the prepared message or CV. The candidate's own wording is kept as written.",
        params: z.object({ id: z.uuid() }),
        body: z.object({ message: Message.optional(), cv: Cv.optional() }).refine((b) => b.message || b.cv, "Send message or cv"),
        response: { 200: z.object({ application: ApplicationOut }) },
      },
    },
    async (request) => ({ application: out(await updateMaterials(currentUser(request).id, request.params.id, request.body).catch(fail)) }),
  );

  app.put(
    "/applications/:id/answers",
    {
      config: { rateLimit: { max: 120, timeWindow: "1 hour" } },
      schema: {
        tags: ["applications"],
        description:
          "Answers the employer's questions (HIRING_PLAN.md H9) while the application is prepared. Yes/no questions take " +
          '"yes" or "no"; an empty answer clears one. With save, the answer is also kept in the saved answers for next ' +
          "time. Sending is refused (answers_missing) until every question has an answer.",
        params: z.object({ id: z.uuid() }),
        body: z.object({
          answers: z
            .array(
              z.object({
                id: QuestionId,
                answer: z
                  .string()
                  .max(ANSWER_MAX)
                  .refine((v) => !v.includes("\0"), "Invalid text"),
                save: z.boolean().optional(),
              }),
            )
            .min(1)
            .max(MAX_QUESTIONS),
        }),
        response: { 200: z.object({ application: ApplicationOut }) },
      },
    },
    async (request) => {
      const user = currentUser(request);
      const updated = await answerQuestions(user.id, request.params.id, request.body.answers).catch(fail);
      return { application: await detailed(updated) };
    },
  );

  app.post(
    "/applications/:id/regenerate",
    {
      config: { rateLimit: { max: 20, timeWindow: "1 hour" } },
      schema: {
        tags: ["applications"],
        params: z.object({ id: z.uuid() }),
        body: z.object({ language: LanguageChoice.optional() }).default({}),
        response: { 202: z.object({ application: ApplicationOut }) },
      },
    },
    async (request, reply) => {
      const updated = await regenerate(currentUser(request).id, request.params.id, request.body.language).catch(fail);
      await enqueue("prepare-application", { applicationId: updated.id });
      return reply.status(202).send({ application: out(updated) });
    },
  );

  app.post(
    "/applications/:id/sent",
    {
      schema: {
        tags: ["applications"],
        description:
          "The candidate confirms they sent the application themselves. Recorded as candidate-confirmed evidence. Refused " +
          "for platform applications (invalid_transition): only the platform itself records those as sent.",
        params: z.object({ id: z.uuid() }),
        response: { 200: z.object({ application: ApplicationOut }) },
      },
    },
    async (request) => ({ application: out(await markSent(currentUser(request).id, request.params.id, "web").catch(fail)) }),
  );

  app.post(
    "/applications/:id/status",
    {
      schema: {
        tags: ["applications"],
        description: "Record what happened next (employer replied, interview, offer, rejection, no response) or withdraw.",
        params: z.object({ id: z.uuid() }),
        body: z.object({ status: z.enum(MANUAL_STATUSES), note: z.string().max(500).optional() }),
        response: { 200: z.object({ application: ApplicationOut }) },
      },
    },
    async (request) => ({
      application: out(await setStatus(currentUser(request).id, request.params.id, request.body.status, request.body.note).catch(fail)),
    }),
  );

  app.get(
    "/applications/:id/cv.pdf",
    {
      config: { rateLimit: { max: 60, timeWindow: "1 hour" } },
      schema: {
        tags: ["applications"],
        params: z.object({ id: z.uuid() }),
        querystring: z.object({ template: CvTemplate.default("ats"), version: z.enum(["original", "current"]).default("original") }),
      },
    },
    async (request, reply) => {
      const a = await getApplication(currentUser(request).id, request.params.id).catch(fail);
      if (!a.materials || a.status === "preparing") throw badRequest("The CV is not ready yet", "not_ready");
      let cv = a.materials.cv;
      if (request.query.version === "current") {
        const refresh = a.materials.currentCv;
        if (refresh?.status !== "ready" || !refresh.cv) throw badRequest("The updated CV is not ready yet", "not_ready");
        if (refresh.profileRevision !== (await currentProfileRevision(a.userId)))
          throw new ApiError(409, "profile_changed", "Refresh this CV again to include the latest confirmed profile.");
        cv = refresh.cv;
      } else if (
        ["prepared", "approved", "failed"].includes(a.status) &&
        a.materials.profileRevision !== (await currentProfileRevision(a.userId))
      ) {
        throw new ApiError(409, "profile_changed", "Refresh the draft to include the latest confirmed profile.");
      }
      const pdf = await renderCvPdf(cv, a.language, request.query.template);
      const name = encodeURIComponent(cvFileName(cv.fullName).replace(/\.pdf$/, `_${request.query.template}.pdf`));
      reply
        .header("content-type", "application/pdf")
        .header("content-disposition", `attachment; filename="${name}"; filename*=UTF-8''${name}`)
        .header("cache-control", "private, no-store");
      return reply.send(pdf);
    },
  );
  app.post(
    "/applications/:id/refresh-cv",
    {
      config: { rateLimit: { max: 20, timeWindow: "1 hour" } },
      schema: {
        tags: ["applications"],
        params: z.object({ id: z.uuid() }),
        description:
          "Prepare a separate updated tailored CV from the current confirmed profile, preserving the original application and evidence.",
        response: { 202: z.object({ application: ApplicationOut }) },
      },
    },
    async (request, reply) =>
      reply
        .status(202)
        .send({ application: await detailed(await requestCurrentCv(currentUser(request).id, request.params.id).catch(fail)) }),
  );
};
