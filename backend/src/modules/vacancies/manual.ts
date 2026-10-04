/**
 * Vacancies added by a candidate: pasted text, a forwarded Telegram post, a link, or a screenshot.
 * Used by the web app and the Telegram bot. The candidate gets an immediate match result.
 */
import * as cheerio from "cheerio";
import { and, eq } from "drizzle-orm";
import { config } from "../../config.js";
import { db } from "../../db/client.js";
import { listings, matches, type MatchNote } from "../../db/schema.js";
import type { AiPart } from "../../ai/index.js";
import { sha256 } from "../../lib/crypto.js";
import { fetchTrusted, fetchUntrusted, HttpError } from "../../lib/http.js";
import { normalize } from "../../lib/text.js";
import { buildProfile } from "../matching/service.js";
import { scoreMatch } from "../matching/score.js";
import { recordEvent } from "../events/service.js";
import { parseChannelPage, parsePostLink } from "../sources/telegram.js";
import { manualSourceId, processListing } from "./pipeline.js";

export type ManualInput = { text?: string; url?: string; images?: AiPart[]; forwardedFrom?: string | null };

export type ManualResult =
  | { status: "ok"; vacancyId: string; matchId: string; excludedBy: MatchNote | null }
  | { status: "not_vacancy" }
  | { status: "unreadable"; reason: string };

const URL_ONLY = /^\s*(https?:\/\/\S+|t\.me\/\S+)\s*$/i;

async function textFromUrl(url: string): Promise<{ text: string; url: string }> {
  const post = parsePostLink(url);
  if (post) {
    const res = await fetchTrusted(`https://t.me/${post.channel}/${post.postId}?embed=1&mode=tme`, { timeoutMs: 15_000 });
    const page = parseChannelPage(res.body.toString("utf8"), post.channel);
    const found = page.posts.find((p) => p.id === post.postId) ?? page.posts[0];
    if (!found?.text) throw new HttpError("Telegram post has no text");
    return { text: found.text, url: `https://t.me/${post.channel}/${post.postId}` };
  }
  const res = await fetchUntrusted(url.startsWith("http") ? url : `https://${url}`, { timeoutMs: 10_000, maxBytes: 2 * 1024 * 1024 });
  if (res.status >= 400) throw new HttpError(`Page returned ${res.status}`, res.status);
  const type = res.contentType.toLowerCase();
  if (type.includes("text/plain")) return { text: res.body.toString("utf8").slice(0, 15000), url: res.finalUrl };
  if (!type.includes("html")) throw new HttpError("Link is not a web page");
  const $ = cheerio.load(res.body.toString("utf8"));
  $("script, style, noscript, svg, nav, footer, header, iframe, form").remove();
  const title = $("meta[property='og:title']").attr("content") ?? $("title").text();
  const main = $("main").text() || $("article").text() || $("body").text();
  const text = `${title}\n\n${main}`
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n\n")
    .trim();
  if (text.length < 80) throw new HttpError("Page has too little text");
  return { text: text.slice(0, 15000), url: res.finalUrl };
}

export async function addVacancyFromCandidate(userId: string, input: ManualInput): Promise<ManualResult> {
  let text = (input.text ?? "").trim();
  let url = input.url?.trim() || null;
  if (!url && URL_ONLY.test(text)) {
    url = text;
    text = "";
  }
  if (url && !text) {
    try {
      ({ text, url } = await textFromUrl(url));
    } catch (err) {
      return { status: "unreadable", reason: err instanceof Error ? err.message : "unreadable" };
    }
  }
  if (!text && !input.images?.length) return { status: "unreadable", reason: "empty" };

  const sourceId = await manualSourceId();
  const externalId = sha256(url ?? (normalize(text) || `image:${userId}:${Date.now()}`));
  const [inserted] = await db
    .insert(listings)
    .values({ sourceId, externalId, url, rawText: text.slice(0, 20000), addedByUserId: userId, postedAt: new Date() })
    .onConflictDoNothing()
    .returning({ id: listings.id });
  const listingId =
    inserted?.id ??
    (await db.query.listings.findFirst({ where: and(eq(listings.sourceId, sourceId), eq(listings.externalId, externalId)) }))!.id;

  const result = await processListing(listingId, { extraImages: input.images });
  if (result.status === "deferred")
    return { status: "unreadable", reason: "Processing is temporarily unavailable. Please try again later." };
  if (result.status === "failed")
    return { status: "unreadable", reason: "This post needs a review. Try pasting its text or the original job link." };
  const vacancyId = result.vacancyIds[0];
  if (!vacancyId) return { status: "not_vacancy" };

  const vacancy = (await db.query.vacancies.findFirst({ where: (v, { eq: e }) => e(v.id, vacancyId) }))!;
  const score = scoreMatch(await buildProfile(userId), vacancy, config.USD_UZS_RATE);
  const [match] = await db
    .insert(matches)
    .values({
      userId,
      vacancyId,
      score: score.score,
      level: score.level,
      reasons: score.reasons,
      gaps: score.gaps,
      unknowns: score.unknowns,
      excludedBy: score.excludedBy,
      notifiedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: [matches.userId, matches.vacancyId],
      set: {
        score: score.score,
        level: score.level,
        reasons: score.reasons,
        gaps: score.gaps,
        unknowns: score.unknowns,
        excludedBy: score.excludedBy,
        updatedAt: new Date(),
      },
    })
    .returning({ id: matches.id });
  await recordEvent({
    userId,
    actor: "candidate",
    type: "vacancy.added",
    entityType: "vacancy",
    entityId: vacancyId,
    data: { via: url ? "link" : input.images?.length ? "image" : "text" },
  });
  return { status: "ok", vacancyId, matchId: match!.id, excludedBy: score.excludedBy };
}
