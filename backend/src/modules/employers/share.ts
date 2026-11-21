/**
 * Link previews (HIRING_PLAN.md H11 step 1): `GET /public/share/v/:id` and `/public/share/c/:slug` answer a small HTML
 * page of Open Graph tags for the apps that draw a card under a shared link (Telegram, WhatsApp, Facebook, X, Slack,
 * LinkedIn, Discord, VK). The web app's nginx sends only those apps' crawlers here, for `/v/<uuid>` and `/c/<slug>`;
 * people get the app.
 *
 * - Real tags only while the employer side is public (`EMPLOYER_SIDE=on`) and the page itself would show: the same
 *   rules as `/public/vacancies/:id` and `/public/companies/:slug`. Anything else (off, the admins' preview, unknown,
 *   closed, unverified, suspended) gets the same generic tags with a 200, so a preview confirms nothing.
 * - Share HTML is a trust boundary: every value is employer text and is escaped for HTML text and attributes; there
 *   is no script, and the API's CSP (`default-src 'none'`) applies.
 * - Never counted as a link open (opens are recorded only by the page's own API call).
 */
import type { FastifyReply } from "fastify";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { config } from "../../config.js";
import type { Locale } from "../../db/schema.js";
import { t } from "../../i18n.js";
import { detectLanguage } from "../../lib/text.js";
import { formatSalary } from "../notifications/telegram.js";
import { findPublicVacancy } from "../vacancies/public.js";
import { logoUrl } from "./company-card.js";
import { liveVacancies, openCompanyBySlug } from "./public-company.js";

/** Escapes text for both element content and quoted attribute values; drops control characters. */
export function escapeHtmlAttr(value: string): string {
  return (
    value
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;")
  );
}

const clip = (text: string, max: number) => {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
};

/** The brand image for previews without a logo: a static file of the web app (no text, so no name in it). */
export const BRAND_IMAGE = "/og-image.png";

const absolute = (path: string) => `${config.WEB_APP_URL.replace(/\/+$/, "")}${path}`;

export type ShareTags = {
  title: string;
  description: string;
  /** A path on the web app or the API, made absolute here. */
  image: string;
  /** The square logo gets a small card; the brand image a large one. */
  card: "summary" | "summary_large_image";
  /** The real page's path, for og:url and the link. */
  path: string;
  locale: Locale;
};

/** The whole preview page. Every value is escaped; nothing here runs. */
export function shareHtml(tags: ShareTags): string {
  const e = escapeHtmlAttr;
  const url = absolute(tags.path);
  const lang = tags.locale === "uz" ? "uz-Latn" : tags.locale;
  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<title>${e(tags.title)}</title>
<meta name="robots" content="noindex">
<meta name="description" content="${e(tags.description)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="${e(config.APP_NAME)}">
<meta property="og:title" content="${e(tags.title)}">
<meta property="og:description" content="${e(tags.description)}">
<meta property="og:image" content="${e(absolute(tags.image))}">
<meta property="og:url" content="${e(url)}">
<meta name="twitter:card" content="${tags.card}">
<meta name="twitter:title" content="${e(tags.title)}">
<meta name="twitter:description" content="${e(tags.description)}">
<meta name="twitter:image" content="${e(absolute(tags.image))}">
<link rel="canonical" href="${e(url)}">
</head>
<body>
<p><a href="${e(url)}">${e(tags.title)}</a></p>
</body>
</html>
`;
}

/** What a preview says when there is nothing it may show. Identical for every hidden case. */
export function genericTags(path: string): ShareTags {
  return {
    title: config.APP_NAME,
    description: t("uz", "share_generic_description"),
    image: BRAND_IMAGE,
    card: "summary_large_image",
    path,
    locale: "uz",
  };
}

const localeOf = (text: string): Locale => {
  const language = detectLanguage(text);
  return language === "ru" ? "ru" : language === "en" ? "en" : "uz";
};

/** A live vacancy's tags: the title, "pay · city · format" in the vacancy's language, and the company logo. */
export async function vacancyTags(id: string): Promise<ShareTags> {
  const path = `/v/${id}`;
  if (config.EMPLOYER_SIDE !== "on" || !z.uuid().safeParse(id).success) return genericTags(path);
  const found = await findPublicVacancy(id, true);
  if (found.status !== "live") return genericTags(path);
  const { vacancy: v, company } = found.row;
  const locale = localeOf(`${v.title}\n${v.description}`);
  const pay = formatSalary(v, locale);
  const place = v.locationText || v.city;
  const format = v.workFormat ? t(locale, `jobs_channel_format.${v.workFormat}`) : null;
  const logo = logoUrl(company);
  return {
    title: clip(`${v.title} · ${company.name}`, 120),
    description: clip([pay, place, format].filter(Boolean).join(" · "), 200),
    image: logo ?? BRAND_IMAGE,
    card: logo ? "summary" : "summary_large_image",
    path,
    locale,
  };
}

/** A verified company's tags: its name, what it is about (or how many vacancies are open) and its logo. */
export async function companyTags(slug: string): Promise<ShareTags> {
  const path = `/c/${encodeURIComponent(slug)}`;
  const company = await openCompanyBySlug(slug);
  if (!company) return genericTags(path);
  const locale = localeOf(`${company.name}\n${company.about ?? ""}`);
  const live = (await liveVacancies(company.id, true)).length;
  const description = company.about
    ? company.about
    : live
      ? t(locale, "share_company_description", { name: company.name, count: live })
      : t(locale, "share_company_none", { name: company.name });
  const logo = logoUrl(company);
  return {
    title: clip(company.name, 120),
    description: clip(description, 200),
    image: logo ?? BRAND_IMAGE,
    card: logo ? "summary" : "summary_large_image",
    path,
    locale,
  };
}

function send(reply: FastifyReply, tags: ShareTags) {
  return reply
    .header("Cache-Control", "public, max-age=600")
    .header("X-Robots-Tag", "noindex")
    .type("text/html; charset=utf-8")
    .send(shareHtml(tags));
}

export const shareRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    "/public/share/v/:id",
    {
      config: { rateLimit: { max: 120, timeWindow: "1 minute" } },
      schema: {
        tags: ["public"],
        description:
          "Link preview HTML for /v/:id (Open Graph and Twitter tags), for link-preview crawlers. Real tags only with " +
          "EMPLOYER_SIDE=on for a live vacancy; generic tags otherwise. Not a link open.",
        params: z.object({ id: z.string().max(64) }),
      },
    },
    async (request, reply) => send(reply, await vacancyTags(request.params.id)),
  );

  app.get(
    "/public/share/c/:slug",
    {
      config: { rateLimit: { max: 120, timeWindow: "1 minute" } },
      schema: {
        tags: ["public"],
        description:
          "Link preview HTML for /c/:slug. Real tags only with EMPLOYER_SIDE=on for a verified, unsuspended company; " +
          "generic tags otherwise.",
        params: z.object({ slug: z.string().max(64) }),
      },
    },
    async (request, reply) => send(reply, await companyTags(request.params.slug)),
  );
};
