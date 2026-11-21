/**
 * Hiring workspace API under /api/v1/employer (EMPLOYER_ADMIN_PLAN.md → M1).
 *
 * Order on every route: the EMPLOYER_SIDE flag (404 while off, before anything else), then the signed-in user,
 * then `companyAccess` for company routes. Writes need the CSRF header like the rest of the API.
 */
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { COMPANY_ROLES, WORKING_LANGUAGES, type CompanyKind, type CompanySize } from "../../db/schema.js";
import { currentUser, requireUser } from "../../http/security.js";
import { normalizePhone } from "../../lib/text.js";
import { companyAccess, requireEmployerSide, ALL_ROLES, OWNER_ROLES } from "./access.js";
import { isHttpsUrl, normalizeTelegram } from "./contacts.js";
import { claimRoutes } from "./claim-routes.js";
import { postingRoutes } from "./posting-routes.js";
import { postingInsightRoutes } from "./posting-insight-routes.js";
import { inviteRoutes } from "./invite-routes.js";
import { interviewRoutes } from "./interview-routes.js";
import { teamRoutes } from "./team-routes.js";
import { todayRoutes } from "./today-routes.js";
import { memberSettingsRoutes } from "./member-settings.js";
import { submissionRoutes } from "./submission-routes.js";
import { brandRoutes, ChannelOut, ImagesOut } from "./brand-routes.js";
import {
  acceptInvite,
  changeMemberRole,
  companiesFor,
  companyView,
  createCompany,
  createInvite,
  listMembers,
  removeMember,
  requestVerification,
  setWorkspace,
  updateCompany,
  type ProfileInput,
} from "./service.js";
import { ApiError } from "../../http/errors.js";
import { notifyAdminsOfReview } from "../admin/review-alerts.js";

const KINDS = ["company", "agency", "individual"] as const satisfies readonly CompanyKind[];
const SIZES = ["1-10", "11-50", "51-200", "201-1000", "1000+"] as const satisfies readonly CompanySize[];

const Role = z.enum(COMPANY_ROLES);
const Verification = z.enum(["unverified", "pending", "verified", "rejected"]);

const CompanySummaryOut = z.object({
  id: z.uuid(),
  name: z.string(),
  role: Role,
  verification: Verification,
  suspended: z.boolean(),
});

const CompanyOut = CompanySummaryOut.extend({
  kind: z.enum(KINDS),
  industry: z.string().nullable(),
  size: z.enum(SIZES).nullable(),
  city: z.string().nullable(),
  about: z.string().nullable(),
  website: z.string().nullable(),
  telegram: z.string().nullable(),
  phone: z.string().nullable(),
  market: z.string(),
  workingLanguage: z.enum(WORKING_LANGUAGES),
  verificationRequest: z.object({ legalName: z.string(), stir: z.string(), proof: z.string(), requestedAt: z.string() }).nullable(),
  verifiedAt: z.string().nullable(),
  reviewReason: z.string().nullable(),
  suspendedReason: z.string().nullable(),
  // H11: set once verified (the public page is /c/<slug>); images by id and version; the own channel.
  slug: z.string().nullable(),
  images: ImagesOut,
  telegramChannel: ChannelOut,
  createdAt: z.string(),
  updatedAt: z.string(),
});

const MemberOut = z.object({ userId: z.uuid(), displayName: z.string().nullable(), role: Role, joinedAt: z.string() });

const noNul = (v: string) => !v.includes("\0");

export { isHttpsUrl, normalizeTelegram };

const Name = z.string().trim().min(2).max(80).refine(noNul, "Invalid name");
const ShortText = (max: number) => z.string().trim().max(max).refine(noNul, "Invalid text");
const Website = z
  .string()
  .trim()
  .max(200)
  .refine((v) => v === "" || isHttpsUrl(v), "Must be an https link");
const Telegram = z
  .string()
  .trim()
  .max(60)
  .refine((v) => v === "" || normalizeTelegram(v) !== null, "Must be a Telegram username");
const Phone = z
  .string()
  .trim()
  .max(30)
  .refine((v) => v === "" || normalizePhone(v) !== null, "Must be an Uzbek phone number");

const ProfileBody = z.object({
  name: Name.optional(),
  kind: z.enum(KINDS).optional(),
  industry: ShortText(80).nullable().optional(),
  size: z.enum(SIZES).nullable().optional(),
  city: ShortText(80).nullable().optional(),
  about: ShortText(1000).nullable().optional(),
  website: Website.nullable().optional(),
  telegram: Telegram.nullable().optional(),
  phone: Phone.nullable().optional(),
  // The assistant's language and script for the team (HIRING_PLAN.md D10).
  workingLanguage: z.enum(WORKING_LANGUAGES).optional(),
});

function normalizeProfile(body: z.infer<typeof ProfileBody>): ProfileInput {
  return {
    ...body,
    telegram: body.telegram ? normalizeTelegram(body.telegram) : body.telegram,
    phone: body.phone ? normalizePhone(body.phone) : body.phone,
  };
}

/** The 9-digit tax number (STIR / INN). Spaces and dashes typed for readability are removed. */
const Stir = z
  .string()
  .max(20)
  .transform((v) => v.replace(/[\s-]/g, ""))
  .refine((v) => /^\d{9}$/.test(v), "STIR must be 9 digits");

const VerificationBody = z.object({
  legalName: z.string().trim().min(2).max(200).refine(noNul, "Invalid name"),
  stir: Stir,
  proof: z.string().trim().min(5).max(500).refine(noNul, "Invalid text"),
});

const CompanyParams = z.object({ companyId: z.uuid() });
const MemberParams = z.object({ companyId: z.uuid(), userId: z.uuid() });

export const employerRoutes: FastifyPluginAsyncZod = async (app) => {
  // The flag comes first: while off, signed-in or not, every route looks like an unknown route.
  app.addHook("onRequest", requireEmployerSide);
  app.addHook("preHandler", requireUser);

  app.get(
    "/companies",
    { schema: { tags: ["employer"], response: { 200: z.object({ items: z.array(CompanySummaryOut) }) } } },
    async (request) => ({ items: await companiesFor(currentUser(request)) }),
  );

  app.post(
    "/companies",
    {
      config: { rateLimit: { max: 10, timeWindow: "1 hour" } },
      schema: {
        tags: ["employer"],
        description: "Creates a company with the caller as its owner and makes hiring the caller's home workspace.",
        body: z.object({
          name: Name,
          kind: z.enum(KINDS),
          city: ShortText(80).nullable().optional(),
          about: ShortText(1000).nullable().optional(),
          // Default: the creator's account language (Uzbek in the Latin script for `uz`).
          workingLanguage: z.enum(WORKING_LANGUAGES).optional(),
        }),
        response: { 201: z.object({ company: CompanyOut }) },
      },
    },
    async (request, reply) => {
      const company = await createCompany(currentUser(request).id, request.body);
      return reply.status(201).send({ company: companyView(company, "owner") });
    },
  );

  app.get(
    "/companies/:companyId",
    { schema: { tags: ["employer"], params: CompanyParams, response: { 200: z.object({ company: CompanyOut }) } } },
    async (request) => {
      const { company, role } = await companyAccess(request, request.params.companyId, { roles: ALL_ROLES });
      return { company: companyView(company, role) };
    },
  );

  app.patch(
    "/companies/:companyId",
    {
      config: { rateLimit: { max: 60, timeWindow: "1 hour" } },
      schema: {
        tags: ["employer"],
        description:
          "Edits the public profile and the working language, the language the assistant writes in for the team " +
          "(owners only). Empty strings clear optional fields.",
        params: CompanyParams,
        body: ProfileBody,
        response: { 200: z.object({ company: CompanyOut }) },
      },
    },
    async (request) => {
      const { role } = await companyAccess(request, request.params.companyId, { write: true, roles: OWNER_ROLES });
      const company = await updateCompany(currentUser(request).id, request.params.companyId, normalizeProfile(request.body));
      return { company: companyView(company, role) };
    },
  );

  app.post(
    "/companies/:companyId/verification",
    {
      config: { rateLimit: { max: 10, timeWindow: "1 hour" } },
      schema: {
        tags: ["employer"],
        description:
          "Asks an admin to verify the company (owners only): legal name, 9-digit STIR and how the admin can confirm that " +
          "the account represents the company. Allowed while unverified or refused; at most 3 requests in 30 days.",
        params: CompanyParams,
        body: VerificationBody,
        response: { 200: z.object({ company: CompanyOut }) },
      },
    },
    async (request) => {
      const { role } = await companyAccess(request, request.params.companyId, { write: true, roles: OWNER_ROLES });
      const company = await requestVerification(currentUser(request).id, request.params.companyId, request.body);
      await notifyAdminsOfReview("company");
      return { company: companyView(company, role) };
    },
  );

  app.get(
    "/companies/:companyId/members",
    {
      schema: {
        tags: ["employer"],
        description: "Team members: display name and role only, never contact or sign-in details.",
        params: CompanyParams,
        response: { 200: z.object({ items: z.array(MemberOut) }) },
      },
    },
    async (request) => {
      await companyAccess(request, request.params.companyId, { roles: ALL_ROLES });
      return { items: await listMembers(request.params.companyId) };
    },
  );

  app.delete(
    "/companies/:companyId/members/:userId",
    {
      schema: {
        tags: ["employer"],
        description: "Removes a member (owners), or leaves the company (anyone). The last owner cannot leave.",
        params: MemberParams,
      },
    },
    async (request, reply) => {
      const me = currentUser(request);
      const self = request.params.userId === me.id;
      // Anyone may leave, even a suspended company; removing someone else is an owner's change to the company.
      await companyAccess(request, request.params.companyId, self ? { roles: ALL_ROLES } : { write: true, roles: OWNER_ROLES });
      await removeMember(me.id, request.params.companyId, request.params.userId);
      return reply.status(204).send();
    },
  );

  app.patch(
    "/companies/:companyId/members/:userId",
    {
      schema: {
        tags: ["employer"],
        description: "Changes a member's role (owners only). A company always keeps at least one owner.",
        params: MemberParams,
        body: z.object({ role: Role }),
        response: { 200: z.object({ items: z.array(MemberOut) }) },
      },
    },
    async (request) => {
      await companyAccess(request, request.params.companyId, { write: true, roles: OWNER_ROLES });
      await changeMemberRole(currentUser(request).id, request.params.companyId, request.params.userId, request.body.role);
      return { items: await listMembers(request.params.companyId) };
    },
  );

  app.post(
    "/companies/:companyId/invites",
    {
      config: { rateLimit: { max: 30, timeWindow: "1 hour" } },
      schema: {
        tags: ["employer"],
        description: "A single-use join link, valid for 7 days (owners only). At most 10 unused links per company.",
        params: CompanyParams,
        body: z.object({ role: Role }),
        response: { 201: z.object({ url: z.string(), expiresAt: z.string() }) },
      },
    },
    async (request, reply) => {
      await companyAccess(request, request.params.companyId, { write: true, roles: OWNER_ROLES });
      return reply.status(201).send(await createInvite(currentUser(request).id, request.params.companyId, request.body.role));
    },
  );

  app.post(
    "/invites/accept",
    {
      config: { rateLimit: { max: 10, timeWindow: "1 hour" } },
      schema: {
        tags: ["employer"],
        description: "Joins the company behind an invite code. Wrong, used and expired codes all return invalid_code.",
        body: z.object({ code: z.string().min(1).max(100) }),
        response: { 200: z.object({ company: CompanyOut }) },
      },
    },
    async (request) => {
      const { code } = request.body;
      if (!/^[A-Za-z0-9_-]{16,100}$/.test(code)) {
        throw new ApiError(400, "invalid_code", "This invite link is wrong, already used or expired. Ask for a new one.");
      }
      const { company, role } = await acceptInvite(currentUser(request).id, code);
      return { company: companyView(company, role) };
    },
  );

  // Vacancy postings (M3). Registered here so the flag and sign-in hooks above apply to them too.
  await app.register(postingRoutes);
  await app.register(postingInsightRoutes);
  await app.register(claimRoutes);
  // The applicant inbox (M5).
  await app.register(submissionRoutes);
  await app.register(inviteRoutes);
  await app.register(interviewRoutes);
  // Assignment, a vacancy's team, interviewers, notes and activity (HIRING_PLAN.md H12).
  await app.register(teamRoutes);
  // Each member's Telegram settings (HIRING_PLAN.md H5).
  await app.register(memberSettingsRoutes);
  // The hiring day: what needs you now and the weekly reports (HIRING_PLAN.md H8).
  await app.register(todayRoutes);
  // Logo, photos, the company channel and the ready Telegram post (HIRING_PLAN.md H11).
  await app.register(brandRoutes);

  app.put(
    "/workspace",
    {
      schema: {
        tags: ["employer"],
        description: "Where the person lands after signing in: job search or hiring.",
        body: z.object({ workspace: z.enum(["candidate", "employer"]) }),
        response: { 200: z.object({ workspace: z.enum(["candidate", "employer"]) }) },
      },
    },
    async (request) => {
      await setWorkspace(currentUser(request).id, request.body.workspace);
      return { workspace: request.body.workspace };
    },
  );
};
