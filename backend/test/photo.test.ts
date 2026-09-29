import { eq } from "drizzle-orm";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, sqlClient } from "../src/db/client.js";
import { users } from "../src/db/schema.js";
import type { App } from "../src/http/server.js";
import { stopQueue } from "../src/jobs/queue.js";
import { getFile } from "../src/lib/storage.js";
import { PHOTO_MAX_BYTES, preparePhoto } from "../src/modules/auth/photo.js";
import { Client, newApp, ORIGIN, resetDb } from "./helpers.js";

let app: App;
const password = "a-strong-passphrase-42";
beforeAll(async () => {
  app = await newApp();
});
beforeEach(resetDb);
afterAll(async () => {
  await app.close();
  await stopQueue();
  await sqlClient.end();
});

const picture = () =>
  sharp({ create: { width: 800, height: 600, channels: 3, background: "#c5f16c" } })
    .jpeg()
    .withExif({ IFD0: { Artist: "Private camera owner" } })
    .toBuffer();
async function account(email = "photo@example.com") {
  const c = new Client(app);
  const result = await c.req("POST", "/api/v1/auth/register", { email, password, displayName: "Aziza", locale: "en" });
  expect(result.status).toBe(201);
  return { c, id: result.body.user.id as string };
}
async function upload(c: Client, data: Buffer, headers: Record<string, string> = {}) {
  const boundary = "photo-test-boundary";
  return app.inject({
    method: "POST",
    url: "/api/v1/auth/me/photo",
    headers: {
      cookie: c.cookie,
      origin: ORIGIN,
      "x-requested-with": "fetch",
      "content-type": `multipart/form-data; boundary=${boundary}`,
      ...headers,
    },
    payload: Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="photo.jpg"\r\nContent-Type: image/jpeg\r\n\r\n`),
      data,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]),
  });
}
const storedAvatar = async (id: string) => (await db.query.users.findFirst({ where: eq(users.id, id) }))!.avatar!;

describe("personal details and profile photos", () => {
  it("trims names, rejects empty names, and preserves unrelated account settings", async () => {
    const { c } = await account();
    expect((await c.req("PATCH", "/api/v1/auth/me", { displayName: "  Азиза Каримова  " })).body.user.displayName).toBe("Азиза Каримова");
    expect((await c.req("PATCH", "/api/v1/auth/me", { displayName: "   " })).status).toBe(400);
    const { body } = await c.req("GET", "/api/v1/auth/me");
    expect(body.user).toMatchObject({ displayName: "Азиза Каримова", locale: "en", avatarUrl: null });
  });
  it("decodes, crops and strips identifying camera metadata", async () => {
    const original = await picture();
    expect((await sharp(original).metadata()).exif).toBeDefined();
    const metadata = await sharp(await preparePhoto(original)).metadata();
    expect(metadata).toMatchObject({ width: 512, height: 512, format: "webp" });
    expect(metadata.exif).toBeUndefined();
    expect(metadata.icc).toBeUndefined();
  });
  it("rejects unsupported content, broken images, excessive pixels and oversized files", async () => {
    const { c } = await account();
    for (const data of [Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), Buffer.from([0xff, 0xd8, 0xff, 0])]) {
      const response = await upload(c, data);
      expect(response.statusCode).toBe(415);
      expect(response.json().error.code).toBe("invalid_photo");
    }
    const huge = await sharp({ create: { width: 6500, height: 6500, channels: 3, background: "white" } })
      .png()
      .toBuffer();
    await expect(preparePhoto(huge)).rejects.toMatchObject({ code: "invalid_photo" });
    const oversized = await upload(c, Buffer.alloc(PHOTO_MAX_BYTES + 1));
    expect(oversized.statusCode).toBe(413);
    expect(oversized.json().error.code).toBe("photo_too_large");
    expect((await c.req("GET", "/api/v1/auth/me")).body.user.avatarUrl).toBeNull();
  });
  it("serves photos only to their owner with no shared or browser cache", async () => {
    const { c } = await account();
    const response = await upload(c, await picture());
    expect(response.statusCode).toBe(200);
    const { user } = response.json();
    expect(user).not.toHaveProperty("avatar");
    const own = await app.inject({ method: "GET", url: user.avatarUrl, headers: { cookie: c.cookie } });
    expect(own.statusCode).toBe(200);
    expect(own.headers["content-type"]).toBe("image/webp");
    expect(own.headers["cache-control"]).toBe("private, no-store");
    expect((await sharp(own.rawPayload).metadata()).width).toBe(512);
    const { c: other } = await account("other@example.com");
    expect((await other.req("GET", user.avatarUrl)).status).toBe(404);
    expect((await new Client(app).req("GET", user.avatarUrl)).status).toBe(401);
    await c.req("DELETE", "/api/v1/auth/me/photo");
  });
  it("requires a session and enforces CSRF on uploads", async () => {
    const { c } = await account();
    const data = await picture();
    expect((await upload(new Client(app), data)).statusCode).toBe(401);
    expect((await upload(c, data, { origin: "https://untrusted.example" })).statusCode).toBe(403);
  });
  it("deletes replaced photos, removals and the photo of a deleted account", async () => {
    const { c, id } = await account();
    const data = await picture();
    expect((await upload(c, data)).statusCode).toBe(200);
    const first = await storedAvatar(id);
    expect((await upload(c, data)).statusCode).toBe(200);
    const second = await storedAvatar(id);
    expect(second.version).not.toBe(first.version);
    await expect(getFile(first.storageKey)).rejects.toMatchObject({ code: "ENOENT" });
    expect((await c.req("DELETE", "/api/v1/auth/me/photo")).body.user.avatarUrl).toBeNull();
    await expect(getFile(second.storageKey)).rejects.toMatchObject({ code: "ENOENT" });
    expect((await c.req("DELETE", "/api/v1/auth/me/photo")).status).toBe(200);
    await upload(c, data);
    const last = await storedAvatar(id);
    expect((await c.req("DELETE", "/api/v1/auth/me", { confirm: "DELETE", password })).status).toBe(204);
    await expect(getFile(last.storageKey)).rejects.toMatchObject({ code: "ENOENT" });
  });
});
