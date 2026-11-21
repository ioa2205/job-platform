/**
 * Hiring H11 — sharing, brand and trust: link previews (escaping, flag rules, generic tags), the ready Telegram post,
 * the company's own channel (fake transports), logo and photos, slugs, the public company page and the answer rate.
 */
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { setAiProvider, type AiProvider } from "../src/ai/index.js";
import type { GenerateObjectRequest } from "../src/ai/types.js";
import { config } from "../src/config.js";
import { db, sqlClient } from "../src/db/client.js";
import { applications, companies, events, postings, submissions, users, vacancyLinkOpens } from "../src/db/schema.js";
import type { App } from "../src/http/server.js";
import { missingTranslations } from "../src/i18n.js";
import { stopQueue } from "../src/jobs/queue.js";
import { cyrillicToLatin, isSlug, slugify } from "../src/lib/translit.js";
import { getFile } from "../src/lib/storage.js";
import { hashtag, POST_MAX, postProblems, templatePost } from "../src/modules/employers/assistant/telegram-post.js";
import { clearTelegramPostCache } from "../src/modules/employers/brand-routes.js";
import { channelUsername, setChannelAdminTransport, type ChannelAdminTransport } from "../src/modules/employers/company-channel.js";
import { ANSWER_MIN_SAMPLE, answerRate, clearReplyDaysCache } from "../src/modules/employers/company-card.js";
import { setJobsChannelTransport, type JobsChannelTransport } from "../src/modules/employers/jobs-channel.js";
import { escapeHtmlAttr } from "../src/modules/employers/share.js";
import { assignMissingSlugs, assignSlug, baseSlug } from "../src/modules/employers/slug.js";
import { Client, newApp, ORIGIN, resetDb } from "./helpers.js";

let app: App;
const saved = { web: config.WEB_APP_URL, channel: config.TELEGRAM_JOBS_CHANNEL, second: config.ADMIN_SECOND_STEP };
beforeAll(async () => {
  app = await newApp();
});
beforeEach(async () => {
  config.EMPLOYER_SIDE = "on";
  config.EMPLOYER_REVIEW_UNVERIFIED = true;
  config.EMPLOYER_AI = "on";
  config.WEB_APP_URL = "https://app.example.uz";
  config.TELEGRAM_JOBS_CHANNEL = "";
  config.ADMIN_SECOND_STEP = false;
  setAiProvider(null);
  setJobsChannelTransport(null);
  setChannelAdminTransport(null);
  clearReplyDaysCache();
  clearTelegramPostCache();
  await resetDb();
});
afterAll(async () => {
  config.EMPLOYER_SIDE = "off";
  config.WEB_APP_URL = saved.web;
  config.TELEGRAM_JOBS_CHANNEL = saved.channel;
  config.ADMIN_SECOND_STEP = saved.second;
  setJobsChannelTransport(null);
  setChannelAdminTransport(null);
  await app.close();
  await stopQueue();
  await sqlClient.end();
});

const E = "/api/v1/employer";
const DAY = 86_400_000;

const CONTENT = {
  title: "Buxgalter",
  description: "Oila Market do‘konlar tarmog‘iga tajribali buxgalter kerak. Birlamchi hujjatlar, 1C da hisob yuritish va oylik hisobotlar.",
  responsibilities: ["1C da hisob yuritish", "Oylik hisobotlar", "Birlamchi hujjatlar", "Inventarizatsiya"],
  mustHaves: ["2 yil tajriba", "1C bilan ishlash"],
  skills: ["1C", "Excel"],
  languagesRequired: [],
  salaryMin: 7_000_000,
  salaryMax: 9_000_000,
  salaryCurrency: "UZS",
  salaryPeriod: "month",
  city: "Toshkent",
  workFormat: "office",
  schedule: "full_time",
  extraContacts: [{ type: "phone", value: "+998901234567" }],
};

let tgIds = 7_000_000;
async function account(role: "candidate" | "admin" = "candidate") {
  const client = new Client(app);
  const email = `${randomUUID()}@example.com`;
  const res = await client.req("POST", "/api/v1/auth/register", { email, password: "Brand-test-passphrase-42!", locale: "en" });
  expect(res.status).toBe(201);
  const [user] = await db.update(users).set({ role }).where(eq(users.email, email)).returning();
  return { client, user: user! };
}

async function company(opts: { verified?: boolean; name?: string } = {}) {
  const owner = await account();
  const r = await owner.client.req("POST", `${E}/companies`, { name: opts.name ?? "Oila Market", kind: "company", city: "toshkent" });
  expect(r.status).toBe(201);
  const companyId = r.body.company.id as string;
  await owner.client.req("PATCH", `${E}/companies/${companyId}`, {
    about: "Oziq-ovqat do‘konlari tarmog‘i.",
    size: "51-200",
    website: "https://oilamarket.uz",
    phone: "+998712000000",
  });
  if (opts.verified !== false) {
    await db.update(companies).set({ verification: "verified", verifiedAt: new Date() }).where(eq(companies.id, companyId));
    await assignSlug(companyId);
  }
  return { ...owner, companyId, base: `${E}/companies/${companyId}` };
}
type Co = Awaited<ReturnType<typeof company>>;

async function posted(c: Co, content: Record<string, unknown> = CONTENT) {
  const d = await c.client.req("POST", `${c.base}/postings`, { content });
  expect(d.status).toBe(201);
  const p = await c.client.req("POST", `${c.base}/postings/${d.body.posting.id}/publish`);
  expect(p.status, JSON.stringify(p.body)).toBe(200);
  return { postingId: d.body.posting.id as string, vacancyId: p.body.posting.vacancyId as string };
}

const slugOf = async (companyId: string) => (await db.query.companies.findFirst({ where: eq(companies.id, companyId) }))!.slug!;

const picture = (width = 800, height = 600) =>
  sharp({ create: { width, height, channels: 3, background: "#c5f16c" } })
    .jpeg()
    .withExif({ IFD0: { Artist: "Private camera owner" } })
    .toBuffer();

async function upload(client: Client, url: string, data: Buffer) {
  const boundary = "brand-test-boundary";
  return app.inject({
    method: "POST",
    url,
    headers: {
      cookie: client.cookie,
      origin: ORIGIN,
      "x-requested-with": "fetch",
      "content-type": `multipart/form-data; boundary=${boundary}`,
    },
    payload: Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="image.jpg"\r\nContent-Type: image/jpeg\r\n\r\n`),
      data,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]),
  });
}

const anon = () => new Client(app);
const share = (path: string, client = anon()) =>
  app.inject({ method: "GET", url: `/api/v1/public/share/${path}`, headers: { cookie: client.cookie } });

describe("slugs", () => {
  it("transliterates Cyrillic and makes ASCII slugs", () => {
    expect(cyrillicToLatin("Ташкент Шоҳ Ғалаба Ўзбекистон")).toBe("Tashkent Shoh G‘alaba O‘zbekiston");
    expect(slugify("ООО «Чорсу Савдо»")).toBe("ooo-chorsu-savdo");
    expect(slugify("Oila Market & Co.")).toBe("oila-market-and-co");
    expect(slugify("Ko‘k Choy")).toBe("kok-choy");
    expect(slugify("Café Élite")).toBe("cafe-elite");
    expect(baseSlug("Яя")).toBe("yaya");
    expect(baseSlug("A")).toBe("a-company");
    expect(baseSlug("!!!")).toBe("company");
    expect(slugify("x".repeat(80))).toHaveLength(50);
    expect(isSlug("oila-market")).toBe(true);
    expect(isSlug("Oila")).toBe(false);
    expect(isSlug("a--b")).toBe(false);
  });

  it("are unique with a number suffix, set at verification, kept, and backfilled", async () => {
    const a = await company({ name: "Oila Market" });
    const b = await company({ name: "OILA market" });
    const c = await company({ name: "Oila  Market!", verified: false });
    expect(await slugOf(a.companyId)).toBe("oila-market");
    expect(await slugOf(b.companyId)).toBe("oila-market-2");
    expect(await assignSlug(b.companyId)).toBe("oila-market-2");

    const admin = await account("admin");
    const v = await admin.client.req("POST", `/api/v1/admin/companies/${c.companyId}/verification`, { decision: "verified" });
    expect(v.status, JSON.stringify(v.body)).toBe(200);
    expect(await slugOf(c.companyId)).toBe("oila-market-3");

    // Verified before H11: the daily maintenance gives an address.
    await db.update(companies).set({ slug: null }).where(eq(companies.id, a.companyId));
    expect(await assignMissingSlugs()).toBe(1);
    expect(await slugOf(a.companyId)).toBe("oila-market");
  });

  it("only admins change a slug; taken and invalid slugs are refused and the change is audited", async () => {
    const a = await company({ name: "Oila Market" });
    const b = await company({ name: "Chorsu" });
    const admin = await account("admin");
    const url = (id: string) => `/api/v1/admin/companies/${id}/slug`;
    expect((await admin.client.req("PATCH", url(b.companyId), { slug: "oila-market" })).body.error.code).toBe("slug_taken");
    expect((await admin.client.req("PATCH", url(b.companyId), { slug: "no" })).body.error.code).toBe("invalid_slug");
    const ok = await admin.client.req("PATCH", url(b.companyId), { slug: "Chorsu-Savdo" });
    expect(ok.status).toBe(200);
    expect(ok.body.slug).toBe("chorsu-savdo");
    const detail = await admin.client.req("GET", `/api/v1/admin/companies/${b.companyId}`);
    expect(detail.body.company.slug).toBe("chorsu-savdo");
    expect(detail.body.history.find((h: { type: string }) => h.type === "admin.company_slug_changed").details).toEqual({
      slug: "chorsu-savdo",
    });
    // Members cannot: the profile ignores it and there is no route.
    await a.client.req("PATCH", a.base, { slug: "mine" } as never);
    expect(await slugOf(a.companyId)).toBe("oila-market");
    expect((await a.client.req("PATCH", url(a.companyId), { slug: "mine" })).status).toBe(403);
  });
});

describe("logo and photos", () => {
  it("are processed to WebP without metadata, at the right sizes, and served to members privately", async () => {
    const c = await company();
    const r = await upload(c.client, `${c.base}/logo`, await picture(900, 300));
    expect(r.statusCode, r.body).toBe(200);
    const { images } = JSON.parse(r.body);
    expect(images.logo.version).toEqual(expect.any(String));
    const stored = (await db.query.companies.findFirst({ where: eq(companies.id, c.companyId) }))!;
    const meta = await sharp(await getFile(stored.logo!.storageKey)).metadata();
    expect(meta).toMatchObject({ format: "webp", width: 512, height: 512 });
    expect(meta.exif).toBeUndefined();
    expect(JSON.stringify(images)).not.toContain("storageKey");

    const photo = await upload(c.client, `${c.base}/photos`, await picture(4000, 2000));
    expect(photo.statusCode).toBe(200);
    const photoId = JSON.parse(photo.body).images.photos[0].id as string;
    const p = (await db.query.companies.findFirst({ where: eq(companies.id, c.companyId) }))!.photos[0]!;
    expect(await sharp(await getFile(p.storageKey)).metadata()).toMatchObject({ format: "webp", width: 1600, height: 800 });

    const own = await app.inject({ method: "GET", url: `${c.base}/logo`, headers: { cookie: c.client.cookie } });
    expect(own.statusCode).toBe(200);
    expect(own.headers["cache-control"]).toBe("private, no-store");
    expect(own.headers["content-type"]).toBe("image/webp");
    const view = await c.client.req("GET", c.base);
    expect(view.body.company.images.photos).toEqual([{ id: photoId, version: p.version }]);

    expect((await c.client.req("DELETE", `${c.base}/photos/${photoId}`)).body.images.photos).toEqual([]);
    expect((await c.client.req("DELETE", `${c.base}/photos/${randomUUID()}`)).status).toBe(404);
  });

  it("refuse large, fake and seventh images; only owners change them; other companies are 404", async () => {
    const c = await company();
    const big = Buffer.concat([await picture(), Buffer.alloc(5 * 1024 * 1024)]);
    expect(JSON.parse((await upload(c.client, `${c.base}/logo`, big)).body).error.code).toBe("image_too_large");
    expect(JSON.parse((await upload(c.client, `${c.base}/logo`, Buffer.from("<svg onload=alert(1)>"))).body).error.code).toBe(
      "invalid_image",
    );
    for (let i = 0; i < 6; i++) expect((await upload(c.client, `${c.base}/photos`, await picture(100, 100))).statusCode).toBe(200);
    const seventh = await upload(c.client, `${c.base}/photos`, await picture(100, 100));
    expect(JSON.parse(seventh.body).error.code).toBe("photo_limit");

    const recruiter = await account();
    const [owner] = await db.select().from(users).where(eq(users.id, c.user.id));
    void owner;
    await db.execute(
      // A recruiter of the same company.
      (await import("drizzle-orm"))
        .sql`insert into company_members (company_id, user_id, role) values (${c.companyId}, ${recruiter.user.id}, 'recruiter')`,
    );
    expect(JSON.parse((await upload(recruiter.client, `${c.base}/logo`, await picture())).body).error.code).toBe("owner_only");
    const stranger = await company({ name: "Other" });
    expect((await upload(stranger.client, `${c.base}/logo`, await picture())).statusCode).toBe(404);
    expect(
      (await app.inject({ method: "GET", url: `${c.base}/photos/${randomUUID()}`, headers: { cookie: stranger.client.cookie } }))
        .statusCode,
    ).toBe(404);
  });

  it("admins see and remove images, and the removal is audited", async () => {
    const c = await company();
    await upload(c.client, `${c.base}/logo`, await picture());
    const photo = JSON.parse((await upload(c.client, `${c.base}/photos`, await picture())).body).images.photos[0].id;
    const admin = await account("admin");
    const detail = await admin.client.req("GET", `/api/v1/admin/companies/${c.companyId}`);
    expect(detail.body.company.images.logo).not.toBeNull();
    const seen = await app.inject({
      method: "GET",
      url: `/api/v1/admin/companies/${c.companyId}/logo`,
      headers: { cookie: admin.client.cookie },
    });
    expect(seen.statusCode).toBe(200);
    expect((await admin.client.req("DELETE", `/api/v1/admin/companies/${c.companyId}/logo`)).body).toEqual({ removed: true });
    expect((await admin.client.req("DELETE", `/api/v1/admin/companies/${c.companyId}/photos/${photo}`)).body).toEqual({ removed: true });
    const after = await admin.client.req("GET", `/api/v1/admin/companies/${c.companyId}`);
    expect(after.body.company.images).toEqual({ logo: null, photos: [] });
    const removed = after.body.history.filter((h: { type: string }) => h.type === "admin.company_image_removed");
    expect(removed.map((h: { details: { image: string } }) => h.details.image).sort()).toEqual(["logo", "photo"]);
  });
});

describe("public company page", () => {
  it("shows a verified company's public profile, logo, photos and live vacancies, and nothing private", async () => {
    const c = await company();
    await upload(c.client, `${c.base}/logo`, await picture());
    await upload(c.client, `${c.base}/photos`, await picture());
    const { vacancyId } = await posted(c);
    const slug = await slugOf(c.companyId);
    const r = await anon().req("GET", `/api/v1/public/companies/${slug}`);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.headers["cache-control"]).toBe("public, max-age=60");
    const co = r.body.company;
    expect(Object.keys(co).sort()).toEqual(
      [
        "about",
        "answerRate",
        "city",
        "industry",
        "kind",
        "logoUrl",
        "name",
        "photos",
        "replyDays",
        "since",
        "size",
        "slug",
        "telegram",
        "vacancies",
        "verifiedSince",
        "website",
      ].sort(),
    );
    expect(co.vacancies.map((v: { id: string }) => v.id)).toEqual([vacancyId]);
    const text = JSON.stringify(r.body);
    for (const secret of ["+998712000000", "+998901234567", c.user.id, c.companyId, "storageKey"]) expect(text).not.toContain(secret);

    const logo = await app.inject({ method: "GET", url: co.logoUrl });
    expect(logo.statusCode).toBe(200);
    expect(logo.headers["cache-control"]).toBe("public, max-age=31536000, immutable");
    expect(logo.headers["content-type"]).toBe("image/webp");
    const stale = await app.inject({ method: "GET", url: `/api/v1/public/companies/${slug}/logo?v=old` });
    expect(stale.headers["cache-control"]).toBe("public, max-age=600");
    expect((await app.inject({ method: "GET", url: co.photos[0].url })).statusCode).toBe(200);

    // The company card beside the vacancy links to the page and shows the logo.
    const card = (await anon().req("GET", `/api/v1/public/vacancies/${vacancyId}`)).body.vacancy.company;
    expect(card).toMatchObject({ slug, logoUrl: co.logoUrl, answerRate: null });
  });

  it("is 404 for unknown, unverified and suspended companies, and follows the flag", async () => {
    const c = await company();
    const slug = await slugOf(c.companyId);
    const get = (client = anon()) => client.req("GET", `/api/v1/public/companies/${slug}`);
    expect((await anon().req("GET", "/api/v1/public/companies/nobody-here")).status).toBe(404);
    expect((await anon().req("GET", "/api/v1/public/companies/Bad_Slug!")).status).toBe(404);

    await db.update(companies).set({ suspendedAt: new Date(), suspendedReason: "fraud" }).where(eq(companies.id, c.companyId));
    expect((await get()).status).toBe(404);
    expect((await app.inject({ method: "GET", url: `/api/v1/public/companies/${slug}/logo` })).statusCode).toBe(404);
    await db.update(companies).set({ suspendedAt: null, verification: "unverified" }).where(eq(companies.id, c.companyId));
    expect((await get()).status).toBe(404);
    await db.update(companies).set({ verification: "verified" }).where(eq(companies.id, c.companyId));
    expect((await get()).status).toBe(200);

    config.EMPLOYER_SIDE = "off";
    expect((await get()).body.error.code).toBe("not_found");
    config.EMPLOYER_SIDE = "admins";
    expect((await get()).status).toBe(404);
    const admin = await account("admin");
    const preview = await get(admin.client);
    expect(preview.status).toBe(200);
    expect(preview.headers["cache-control"]).toBe("private, no-store");
  });
});

describe("link previews", () => {
  it("escape employer text and show pay · place · format with the logo", async () => {
    const c = await company({ name: `Evil "Co" <b>` });
    await upload(c.client, `${c.base}/logo`, await picture());
    const title = `Kassir</title><script>alert(1)</script>"' onmouseover="x`;
    const { vacancyId } = await posted(c, { ...CONTENT, title });
    const opensBefore = await db.select().from(vacancyLinkOpens);
    const r = await share(`v/${vacancyId}`);
    expect(r.statusCode).toBe(200);
    expect(r.headers["content-type"]).toContain("text/html");
    expect(r.headers["cache-control"]).toBe("public, max-age=600");
    const html = r.body;
    expect(html).not.toContain("<script>");
    expect(html).not.toContain(`" onmouseover="x`);
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;&quot;&#39; onmouseover=&quot;x");
    expect(html).toContain("Evil &quot;Co&quot; &lt;b&gt;");
    expect(html).toContain(`<meta property="og:url" content="https://app.example.uz/v/${vacancyId}">`);
    expect(html).toMatch(/og:description" content="7 000 000 – 9 000 000 so‘m · Tashkent · Ofisda"/);
    expect(html).toMatch(/og:image" content="https:\/\/app\.example\.uz\/api\/v1\/public\/companies\/[a-z0-9-]+\/logo\?v=/);
    expect(html).toContain(`<meta name="twitter:card" content="summary">`);
    // A preview is not a link open.
    expect(await db.select().from(vacancyLinkOpens)).toEqual(opensBefore);
    expect(escapeHtmlAttr("a\u0000b<\"'&")).toBe("ab&lt;&quot;&#39;&amp;");
  });

  it("give generic tags while the employer side is not public, and for anything hidden", async () => {
    const c = await company();
    const { vacancyId, postingId } = await posted(c);
    const slug = await slugOf(c.companyId);
    const isGeneric = (html: string) =>
      html.includes(`<meta property="og:title" content="${config.APP_NAME}">`) &&
      html.includes("https://app.example.uz/og-image.png") &&
      !html.includes("Buxgalter") &&
      !html.includes("Oila Market");
    expect(isGeneric((await share(`v/${vacancyId}`)).body)).toBe(false);
    expect(isGeneric((await share(`c/${slug}`)).body)).toBe(false);
    expect((await share(`c/${slug}`)).body).toContain("Oziq-ovqat");

    for (const mode of ["off", "admins"] as const) {
      config.EMPLOYER_SIDE = mode;
      const admin = await account("admin");
      expect(isGeneric((await share(`v/${vacancyId}`, admin.client)).body)).toBe(true);
      expect(isGeneric((await share(`c/${slug}`, admin.client)).body)).toBe(true);
    }
    config.EMPLOYER_SIDE = "on";
    expect(isGeneric((await share(`v/${randomUUID()}`)).body)).toBe(true);
    expect(isGeneric((await share("v/not-a-uuid")).body)).toBe(true);
    expect(isGeneric((await share("c/nobody")).body)).toBe(true);
    await c.client.req("POST", `${c.base}/postings/${postingId}/close`, { reason: "filled" });
    expect(isGeneric((await share(`v/${vacancyId}`)).body)).toBe(true);
    await db.update(companies).set({ verification: "unverified" }).where(eq(companies.id, c.companyId));
    expect(isGeneric((await share(`c/${slug}`)).body)).toBe(true);
  });
});

function provider(reply: { body: string; hashtags: string[] }, calls: GenerateObjectRequest<unknown>[]): AiProvider {
  return {
    name: "custom",
    supportsImages: false,
    supportsPdf: false,
    modelFor: () => "fake-flash-lite",
    async generateObject<T>(req: GenerateObjectRequest<T>) {
      calls.push(req as GenerateObjectRequest<unknown>);
      return { data: reply as T, model: "fake-flash-lite", usage: { inputTokens: 10, outputTokens: 10 } } as never;
    },
  };
}

describe("ready Telegram post", () => {
  it("falls back to a template with the facts, the link and hashtags, within 1,000 characters", async () => {
    const c = await company();
    const { postingId, vacancyId } = await posted(c);
    const url = `${c.base}/postings/${postingId}/telegram-post`;
    const short = await c.client.req("POST", url, { style: "short" });
    expect(short.status, JSON.stringify(short.body)).toBe(200);
    expect(short.body.source).toBe("template");
    expect(short.body.text).toContain("Buxgalter");
    expect(short.body.text).toContain("7 000 000 – 9 000 000 so‘m");
    expect(short.body.text).toContain(`https://app.example.uz/v/${vacancyId}`);
    expect(short.body.text).toMatch(/#vakansiya #buxgalter #Tashkent$/);
    expect(short.body.text).not.toContain("1C da hisob");
    const full = await c.client.req("POST", url, { style: "full" });
    expect(full.body.text).toContain("• 1C da hisob yuritish");
    expect(full.body.text).not.toContain("Inventarizatsiya");
    expect(full.body.text).toContain("• 2 yil tajriba");
    expect(full.body.text).toContain("To‘liq kun");
    expect(full.body.text).not.toContain("+998901234567");

    const long = templatePost({
      vacancy: {
        ...CONTENT,
        description: "x",
        locationText: null,
        responsibilities: ["y".repeat(400), "z".repeat(400), "w".repeat(400)],
      } as never,
      mustHaves: ["m".repeat(300)],
      link: "https://app.example.uz/v/1",
      style: "full",
    });
    expect(long.length).toBeLessThanOrEqual(POST_MAX);
    expect(long).toContain("https://app.example.uz/v/1");
    expect(hashtag("Toshkent shahri!")).toBe("#Toshkentshahri");
    expect(hashtag("?")).toBeNull();
  });

  it("uses the fast model's body when it invents nothing, is cached per content and style, and needs a live vacancy", async () => {
    const calls: GenerateObjectRequest<unknown>[] = [];
    setAiProvider(provider({ body: "📌 Buxgalter kerak!\n💰 7 000 000 – 9 000 000 so‘m", hashtags: ["buxgalter", "Toshkent ish"] }, calls));
    const c = await company();
    const { postingId } = await posted(c);
    const url = `${c.base}/postings/${postingId}/telegram-post`;
    const r = await c.client.req("POST", url, { style: "short" });
    expect(r.body.source).toBe("ai");
    expect(r.body.text).toMatch(/#buxgalter #Toshkentish$/);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.tier).toBe("fast");
    const prompt = calls[0]!.parts.map((p) => (p.type === "text" ? p.text : "")).join("\n");
    expect(prompt).not.toContain("+998901234567");
    await c.client.req("POST", url, { style: "short" });
    expect(calls).toHaveLength(1);
    const written = await db.select().from(events).where(eq(events.type, "employer.telegram_post_written"));
    expect(written).toHaveLength(1);

    const input = { vacancy: { ...CONTENT, locationText: null } as never, mustHaves: [], link: "x", style: "short" as const };
    expect(postProblems("Maosh 12 000 000 so‘m", input)).toEqual(["number"]);
    expect(postProblems("Maosh 7 000 000 so‘m", input)).toEqual([]);
    expect(postProblems("Yozing: t.me/hr", input)).toEqual(["link"]);
    setAiProvider(provider({ body: "Maosh 12 000 000 so‘m, bonus bilan!", hashtags: [] }, calls));
    expect((await c.client.req("POST", url, { style: "full" })).body.source).toBe("template");

    const draft = await c.client.req("POST", `${c.base}/postings`, { content: CONTENT });
    expect(
      (await c.client.req("POST", `${c.base}/postings/${draft.body.posting.id}/telegram-post`, { style: "short" })).body.error.code,
    ).toBe("posting_not_live");
    const stranger = await company({ name: "Other" });
    expect((await stranger.client.req("POST", `${stranger.base}/postings/${postingId}/telegram-post`, { style: "short" })).status).toBe(
      404,
    );
  });
});

function channelFakes(opts: { chat?: "missing" | "group"; bot?: string; botCanPost?: boolean; person?: string } = {}) {
  const admin: ChannelAdminTransport = {
    async chat() {
      if (opts.chat === "missing") return null;
      return { id: -1001234, type: opts.chat === "group" ? "supergroup" : "channel", title: "Oila Market jobs" };
    },
    async member(_chat, userId) {
      if (userId === 42) return { status: opts.bot ?? "administrator", canPost: opts.botCanPost ?? true };
      return { status: opts.person ?? "creator", canPost: true };
    },
    async botId() {
      return 42;
    },
  };
  const sent: Array<{ chat: string; html: string }> = [];
  const edits: Array<{ chat: string; messageId: number; html: string }> = [];
  let next = 500;
  const tg: JobsChannelTransport = {
    async send(chat, html) {
      sent.push({ chat, html });
      return next++;
    },
    async edit(chat, messageId, html) {
      edits.push({ chat, messageId, html });
    },
    async remove() {},
  };
  setChannelAdminTransport(admin);
  setJobsChannelTransport(tg);
  return { sent, edits };
}

describe("the company's own channel", () => {
  async function linked() {
    const c = await company();
    await db.update(users).set({ telegramId: ++tgIds }).where(eq(users.id, c.user.id));
    return c;
  }

  it("connects only after both checks, posts each live vacancy once and edits it on close", async () => {
    const c = await linked();
    const put = (username = "@oilamarket_jobs") => c.client.req("PUT", `${c.base}/telegram-channel`, { username });
    channelFakes({ chat: "missing" });
    expect((await put()).body.error.code).toBe("channel_not_found");
    channelFakes({ chat: "group" });
    expect((await put()).body.error.code).toBe("not_a_channel");
    channelFakes({ bot: "member" });
    expect((await put()).body.error.code).toBe("bot_not_admin");
    channelFakes({ botCanPost: false });
    expect((await put()).body.error.code).toBe("bot_cannot_post");
    channelFakes({ person: "member" });
    expect((await put()).body.error.code).toBe("not_channel_admin");
    expect((await put("not a channel!")).body.error.code).toBe("invalid_channel");

    const { sent, edits } = channelFakes();
    const ok = await put("https://t.me/oilamarket_jobs");
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect(ok.body.channel).toEqual({
      username: "@oilamarket_jobs",
      title: "Oila Market jobs",
      connectedAt: expect.any(String),
      lastError: null,
      lastErrorAt: null,
    });
    expect(JSON.stringify(ok.body)).not.toContain("-1001234");

    const { postingId } = await posted(c);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.chat).toBe("-1001234");
    expect(sent[0]!.html).toContain("<b>Buxgalter</b>");
    expect(sent[0]!.html).not.toContain("+998901234567");
    // Publishing again (an edit, a resume) does not post twice.
    await c.client.req("PATCH", `${c.base}/postings/${postingId}`, { content: { ...CONTENT, title: "Bosh buxgalter" } });
    expect(sent).toHaveLength(1);
    await c.client.req("POST", `${c.base}/postings/${postingId}/close`, { reason: "filled" });
    expect(edits).toHaveLength(1);
    expect(edits[0]).toMatchObject({ chat: "-1001234", messageId: 500 });
    expect(edits[0]!.html).toContain("This vacancy is closed.");

    expect((await c.client.req("DELETE", `${c.base}/telegram-channel`)).body).toEqual({ channel: null });
    expect((await c.client.req("GET", c.base)).body.company.telegramChannel).toBeNull();
  });

  it("needs a verified company and a Telegram sign-in, records failures, and never posts in the preview", async () => {
    channelFakes();
    const unverified = await company({ verified: false, name: "Nova" });
    expect((await unverified.client.req("PUT", `${unverified.base}/telegram-channel`, { username: "@nova_jobs" })).body.error.code).toBe(
      "not_verified",
    );
    const c = await company();
    expect((await c.client.req("PUT", `${c.base}/telegram-channel`, { username: "@oila_jobs" })).body.error.code).toBe(
      "telegram_not_linked",
    );
    await db.update(users).set({ telegramId: ++tgIds }).where(eq(users.id, c.user.id));
    expect((await c.client.req("PUT", `${c.base}/telegram-channel`, { username: "@oila_jobs" })).status).toBe(200);

    setJobsChannelTransport({
      async send() {
        throw new Error("Forbidden: bot is not a member");
      },
      async edit() {},
      async remove() {},
    });
    const { postingId } = await posted(c);
    const view = (await c.client.req("GET", c.base)).body.company.telegramChannel;
    expect(view.lastError).toBe("post_failed");
    const row = await db.query.postings.findFirst({ where: eq(postings.id, postingId) });
    expect(row!.companyChannelPost).toBeNull();

    const { sent } = channelFakes();
    config.EMPLOYER_SIDE = "admins";
    await db.update(users).set({ role: "admin" }).where(eq(users.id, c.user.id));
    await posted(c, { ...CONTENT, title: "Kassir" });
    expect(sent).toHaveLength(0);
  });

  it("is withdrawn when the company is suspended", async () => {
    const c = await linked();
    channelFakes();
    await c.client.req("PUT", `${c.base}/telegram-channel`, { username: "@oila_jobs" });
    const removed: number[] = [];
    setJobsChannelTransport({
      async send() {
        return 900;
      },
      async edit() {},
      async remove(_chat, messageId) {
        removed.push(messageId);
      },
    });
    const { postingId } = await posted(c);
    const admin = await account("admin");
    await admin.client.req("POST", `/api/v1/admin/companies/${c.companyId}/suspension`, { suspended: true, reason: "fraud" });
    expect(removed).toEqual([900]);
    expect((await db.query.postings.findFirst({ where: eq(postings.id, postingId) }))!.companyChannelPost).toEqual({
      chatId: -1001234,
      messageId: -1,
    });
    expect(channelUsername("t.me/abc")).toBeNull();
    expect(channelUsername("@Oila_Jobs")).toBe("@Oila_Jobs");
  });
});

describe("answer rate", () => {
  async function applicant(companyId: string, vacancyId: string, postingId: string, daysAgo: number, answered: boolean, stage?: string) {
    const [u] = await db
      .insert(users)
      .values({ email: `${randomUUID()}@example.com` })
      .returning();
    const [a] = await db
      .insert(applications)
      .values({ userId: u!.id, vacancyId, channel: "platform", target: "", language: "uz", status: "submitted" })
      .returning();
    const deliveredAt = new Date(Date.now() - daysAgo * DAY);
    await db.insert(submissions).values({
      applicationId: a!.id,
      vacancyId,
      postingId,
      companyId,
      candidateUserId: u!.id,
      stage: (stage ?? (answered ? "contacted" : "new")) as never,
      deliveredAt,
      answeredAt: answered ? new Date(deliveredAt.getTime() + DAY) : null,
    });
  }

  it("counts answered platform applicants from 10 up, in tenths, leaving out recent ones and withdrawals", async () => {
    const c = await company();
    const { vacancyId, postingId } = await posted(c);
    for (let i = 0; i < ANSWER_MIN_SAMPLE - 1; i++) await applicant(c.companyId, vacancyId, postingId, 20, i < 8);
    // Too recent to count, too old to count, and withdrawn.
    await applicant(c.companyId, vacancyId, postingId, 5, false);
    await applicant(c.companyId, vacancyId, postingId, 100, true);
    await applicant(c.companyId, vacancyId, postingId, 30, true, "withdrawn");
    expect(await answerRate(c.companyId)).toBeNull();
    clearReplyDaysCache();
    await applicant(c.companyId, vacancyId, postingId, 20, true);
    // 9 answered of 10.
    expect(await answerRate(c.companyId)).toBe(9);
    // Closing the vacancy makes the recent one count too: 9 of 11 ≈ 8 in 10.
    clearReplyDaysCache();
    await c.client.req("POST", `${c.base}/postings/${postingId}/close`, { reason: "filled", tell: false });
    expect(await answerRate(c.companyId)).toBe(8);
    clearReplyDaysCache();
    const card = (await anon().req("GET", `/api/v1/public/companies/${await slugOf(c.companyId)}`)).body.company;
    expect(card.answerRate).toBe(8);
  });
});

it("has every new Telegram text in uz, ru and en", () => {
  expect(missingTranslations()).toEqual([]);
});
