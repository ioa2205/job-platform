import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import sharp from "sharp";
import { z } from "zod";
import { db } from "../../db/client.js";
import { users } from "../../db/schema.js";
import { ApiError, badRequest, notFound } from "../../http/errors.js";
import { currentUser, requireUser } from "../../http/security.js";
import { deleteFile, getFile, putFile, sniffFileType } from "../../lib/storage.js";
import { logger } from "../../logger.js";
import { UserOut } from "./schemas.js";
import { accountOut } from "../employers/service.js";

export const PHOTO_MAX_BYTES = 5 * 1024 * 1024;

/** Decode pixels, honour camera orientation, and discard metadata before storing a small square. */
export async function preparePhoto(data: Buffer): Promise<Buffer> {
  if (data.length > PHOTO_MAX_BYTES) throw new ApiError(413, "photo_too_large", "Choose a photo smaller than 5 MB");
  const type = sniffFileType(data);
  if (!type || !["image/jpeg", "image/png", "image/webp"].includes(type)) {
    throw new ApiError(415, "invalid_photo", "Choose a JPG, PNG or WebP photo");
  }
  try {
    return await sharp(data, { limitInputPixels: 40_000_000, failOn: "warning" })
      .rotate()
      .resize(512, 512, { fit: "cover", position: "centre" })
      .webp({ quality: 85 })
      .toBuffer();
  } catch {
    throw new ApiError(415, "invalid_photo", "This photo could not be read");
  }
}

const cleanup = (key: string) => deleteFile(key).catch((err: unknown) => logger.warn({ err }, "Could not remove old profile photo"));

async function replacePhoto(userId: string, avatar: typeof users.$inferSelect.avatar) {
  // Serialize replacements so concurrent uploads cannot leave an orphaned file.
  const result = await db.transaction(async (tx) => {
    const [previous] = await tx.select({ avatar: users.avatar }).from(users).where(eq(users.id, userId)).for("update");
    if (!previous) throw notFound("Account");
    const [user] = await tx.update(users).set({ avatar, updatedAt: new Date() }).where(eq(users.id, userId)).returning();
    return { user: user!, previous: previous.avatar };
  });
  if (result.previous) await cleanup(result.previous.storageKey);
  return result.user;
}

export const photoRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook("preHandler", requireUser);
  app.post(
    "/me/photo",
    {
      config: { rateLimit: { max: 20, timeWindow: "1 hour" } },
      schema: {
        tags: ["account"],
        consumes: ["multipart/form-data"],
        description: "Upload a private profile photo (JPG, PNG, WebP; 5 MB maximum).",
        response: { 200: z.object({ user: UserOut }) },
      },
    },
    async (request) => {
      let data: Buffer;
      try {
        const file = await request.file({ limits: { fileSize: PHOTO_MAX_BYTES, files: 1 } });
        if (!file) throw badRequest("Attach a photo");
        data = await file.toBuffer();
      } catch (error) {
        if (error instanceof Error && "code" in error && error.code === "FST_REQ_FILE_TOO_LARGE") {
          throw new ApiError(413, "photo_too_large", "Choose a photo smaller than 5 MB");
        }
        throw error;
      }
      const storageKey = await putFile(await preparePhoto(data));
      try {
        const user = await replacePhoto(currentUser(request).id, { storageKey, version: randomUUID() });
        return { user: await accountOut(user) };
      } catch (error) {
        await cleanup(storageKey);
        throw error;
      }
    },
  );
  app.get(
    "/me/photo",
    { schema: { tags: ["account"], description: "Read the signed-in candidate's photo. Never public or cacheable." } },
    async (request, reply) => {
      const avatar = currentUser(request).avatar;
      if (!avatar) throw notFound("Photo");
      return reply
        .header("Cache-Control", "private, no-store")
        .header("X-Content-Type-Options", "nosniff")
        .type("image/webp")
        .send(await getFile(avatar.storageKey));
    },
  );
  app.delete("/me/photo", { schema: { tags: ["account"], response: { 200: z.object({ user: UserOut }) } } }, async (request) => ({
    user: await accountOut(await replacePhoto(currentUser(request).id, null)),
  }));
};
