/**
 * Brand and sharing routes of the hiring workspace (HIRING_PLAN.md H11): the logo and photos, the company's own
 * Telegram channel, and the ready Telegram post of a live vacancy. Registered inside `employerRoutes`, so the flag and
 * sign-in hooks run first; every route then uses `companyAccess`, and changes are owners' (the post is anyone's).
 */
import { and, eq } from "drizzle-orm";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { config } from "../../config.js";
import { db } from "../../db/client.js";
import { postings, vacancies } from "../../db/schema.js";
import { ApiError } from "../../http/errors.js";
import { currentUser } from "../../http/security.js";
import { recordEvent } from "../events/service.js";
import { companyAccess, DECIDING_ROLES, OWNER_ROLES, ALL_ROLES } from "./access.js";
import { POST_STYLES, postHash, writeTelegramPost, type PostResult } from "./assistant/telegram-post.js";
import { addPhoto, imagesOut, readImageUpload, removeLogo, removePhoto, setLogo } from "./brand-images.js";
import { channelOut, connectChannel, disconnectChannel } from "./company-channel.js";
import { sendPrivateImage } from "./public-company.js";
import { refuseOverCompanyLimit } from "./submission-routes.js";

const CompanyParams = z.object({ companyId: z.uuid() });
const PhotoParams = CompanyParams.extend({ photoId: z.uuid() });
const PostingParams = CompanyParams.extend({ postingId: z.uuid() });

export const ImagesOut = z.object({
  logo: z.object({ version: z.string() }).nullable(),
  photos: z.array(z.object({ id: z.uuid(), version: z.string() })),
});

export const ChannelOut = z
  .object({
    username: z.string(),
    title: z.string().nullable(),
    connectedAt: z.string(),
    lastError: z.enum(["post_failed", "edit_failed"]).nullable(),
    lastErrorAt: z.string().nullable(),
  })
  .nullable();

const POST_EVENT = "employer.telegram_post_written";
const POSTS_PER_HOUR = 30;
const POST_CACHE_MAX = 500;
const POST_CACHE_MS = 24 * 3_600_000;
const postCache = new Map<string, { at: number; value: PostResult }>();

/** Tests only. */
export function clearTelegramPostCache(): void {
  postCache.clear();
}

async function companyEvent(userId: string, companyId: string, type: string) {
  await recordEvent({ userId, actor: "employer", type, entityType: "company", entityId: companyId });
}

const multipart = {
  consumes: ["multipart/form-data"],
  tags: ["employer"],
};

export const brandRoutes: FastifyPluginAsyncZod = async (app) => {
  app.post(
    "/companies/:companyId/logo",
    {
      config: { rateLimit: { max: 30, timeWindow: "1 hour" } },
      schema: {
        ...multipart,
        description:
          "Uploads the company logo (owners only): JPG, PNG or WebP up to 5 MB, stored as a 512 px square WebP without " +
          "metadata. Shown publicly only once the company is verified.",
        params: CompanyParams,
        response: { 200: z.object({ images: ImagesOut }) },
      },
    },
    async (request) => {
      const { company } = await companyAccess(request, request.params.companyId, { write: true, roles: OWNER_ROLES });
      const images = await setLogo(company.id, await readImageUpload(request));
      await companyEvent(currentUser(request).id, company.id, "company.logo_set");
      return { images: imagesOut(images) };
    },
  );

  app.delete(
    "/companies/:companyId/logo",
    { schema: { tags: ["employer"], params: CompanyParams, response: { 200: z.object({ images: ImagesOut }) } } },
    async (request) => {
      const { company } = await companyAccess(request, request.params.companyId, { write: true, roles: OWNER_ROLES });
      const { images, removed } = await removeLogo(company.id);
      if (removed) await companyEvent(currentUser(request).id, company.id, "company.logo_removed");
      return { images: imagesOut(images) };
    },
  );

  app.get(
    "/companies/:companyId/logo",
    { schema: { tags: ["employer"], description: "The logo for the company's members (never cached).", params: CompanyParams } },
    async (request, reply) => {
      const { company } = await companyAccess(request, request.params.companyId, { roles: ALL_ROLES });
      if (!company.logo) throw new ApiError(404, "not_found", "Logo not found");
      return sendPrivateImage(reply, company.logo);
    },
  );

  app.post(
    "/companies/:companyId/photos",
    {
      config: { rateLimit: { max: 30, timeWindow: "1 hour" } },
      schema: {
        ...multipart,
        description:
          "Adds a photo (owners only): JPG, PNG or WebP up to 5 MB, stored as WebP at most 1,600 px without metadata. " +
          "At most 6 (409 photo_limit).",
        params: CompanyParams,
        response: { 200: z.object({ images: ImagesOut }) },
      },
    },
    async (request) => {
      const { company } = await companyAccess(request, request.params.companyId, { write: true, roles: OWNER_ROLES });
      const images = await addPhoto(company.id, await readImageUpload(request));
      await companyEvent(currentUser(request).id, company.id, "company.photo_added");
      return { images: imagesOut(images) };
    },
  );

  app.delete(
    "/companies/:companyId/photos/:photoId",
    { schema: { tags: ["employer"], params: PhotoParams, response: { 200: z.object({ images: ImagesOut }) } } },
    async (request) => {
      const { company } = await companyAccess(request, request.params.companyId, { write: true, roles: OWNER_ROLES });
      const images = await removePhoto(company.id, request.params.photoId);
      await companyEvent(currentUser(request).id, company.id, "company.photo_removed");
      return { images: imagesOut(images) };
    },
  );

  app.get(
    "/companies/:companyId/photos/:photoId",
    { schema: { tags: ["employer"], description: "A photo for the company's members (never cached).", params: PhotoParams } },
    async (request, reply) => {
      const { company } = await companyAccess(request, request.params.companyId, { roles: ALL_ROLES });
      const photo = company.photos.find((p) => p.id === request.params.photoId);
      if (!photo) throw new ApiError(404, "not_found", "Photo not found");
      return sendPrivateImage(reply, photo);
    },
  );

  app.put(
    "/companies/:companyId/telegram-channel",
    {
      config: { rateLimit: { max: 10, timeWindow: "1 hour" } },
      schema: {
        tags: ["employer"],
        description:
          "Connects the company's own Telegram channel by its @username (verified companies, owners only). Our bot must be " +
          "an administrator allowed to post there, and the caller's Telegram account an administrator of the channel. " +
          "Codes: not_verified, telegram_not_linked, invalid_channel, channel_not_found, not_a_channel, bot_not_admin, " +
          "bot_cannot_post, not_channel_admin, telegram_unavailable. Vacancies that go live afterwards are posted there.",
        params: CompanyParams,
        body: z.object({ username: z.string().max(80) }),
        response: { 200: z.object({ channel: ChannelOut }) },
      },
    },
    async (request) => {
      const { company } = await companyAccess(request, request.params.companyId, { write: true, roles: OWNER_ROLES });
      const userId = currentUser(request).id;
      const channel = await connectChannel(company, userId, request.body.username);
      await companyEvent(userId, company.id, "company.channel_connected");
      return { channel: channelOut(channel) };
    },
  );

  app.delete(
    "/companies/:companyId/telegram-channel",
    {
      schema: {
        tags: ["employer"],
        description: "Disconnects the company's channel (owners only; also while suspended). Posted messages stay.",
        params: CompanyParams,
        response: { 200: z.object({ channel: ChannelOut }) },
      },
    },
    async (request) => {
      // Disconnecting only reduces what we post, so a suspended company may do it too.
      const { company } = await companyAccess(request, request.params.companyId, { roles: OWNER_ROLES });
      if (company.telegramChannel && (await disconnectChannel(company.id))) {
        await companyEvent(currentUser(request).id, company.id, "company.channel_disconnected");
      }
      return { channel: null };
    },
  );

  app.post(
    "/companies/:companyId/postings/:postingId/telegram-post",
    {
      config: { rateLimit: { max: 120, timeWindow: "1 hour" } },
      schema: {
        tags: ["employer"],
        description:
          "A ready Telegram post for a live vacancy, for the employer to copy (HIRING_PLAN.md H11). style: short (title, " +
          "pay, place, format, link, hashtags) or full (adds the schedule, 3 duties and the must-haves). Up to 1,000 " +
          "characters in the vacancy's language; source: ai, or template without AI. Cached per content and style; new " +
          "posts at most 30 an hour per company (429 rate_limited). 409 posting_not_live unless the vacancy is live.",
        params: PostingParams,
        body: z.object({ style: z.enum(POST_STYLES) }),
        response: { 200: z.object({ text: z.string(), source: z.enum(["ai", "template"]) }) },
      },
    },
    async (request) => {
      const { company } = await companyAccess(request, request.params.companyId, { write: true, roles: DECIDING_ROLES });
      const [row] = await db
        .select({ posting: postings, vacancy: vacancies })
        .from(postings)
        .innerJoin(vacancies, eq(vacancies.id, postings.vacancyId))
        .where(and(eq(postings.id, request.params.postingId), eq(postings.companyId, company.id)))
        .limit(1);
      if (!row) {
        const exists = await db.query.postings.findFirst({
          where: and(eq(postings.id, request.params.postingId), eq(postings.companyId, company.id)),
          columns: { id: true },
        });
        if (!exists) throw new ApiError(404, "not_found", "Posting not found");
        throw new ApiError(409, "posting_not_live", "Only a live vacancy can be shared");
      }
      if (row.posting.status !== "published" || row.vacancy.status !== "active") {
        throw new ApiError(409, "posting_not_live", "Only a live vacancy can be shared");
      }
      const input = {
        vacancy: row.vacancy,
        mustHaves: row.posting.content.mustHaves ?? [],
        link: `${config.WEB_APP_URL.replace(/\/+$/, "")}/v/${row.vacancy.id}`,
        style: request.body.style,
      };
      const key = `${row.posting.id}:${postHash(input)}`;
      const hit = postCache.get(key);
      if (hit && Date.now() - hit.at < POST_CACHE_MS) return hit.value;
      await refuseOverCompanyLimit(company.id, POST_EVENT, POSTS_PER_HOUR);
      const userId = currentUser(request).id;
      await recordEvent({
        userId,
        actor: "employer",
        type: POST_EVENT,
        entityType: "company",
        entityId: company.id,
        data: { postingId: row.posting.id, style: request.body.style },
      });
      const value = await writeTelegramPost(company, userId, input);
      if (postCache.size >= POST_CACHE_MAX) postCache.delete(postCache.keys().next().value!);
      postCache.set(key, { at: Date.now(), value });
      return value;
    },
  );
};
