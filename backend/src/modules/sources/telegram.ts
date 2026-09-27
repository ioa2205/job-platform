/**
 * Collects posts from public Telegram channels through their public web preview (https://t.me/s/<channel>).
 * No Telegram account is used; only public channels can be read this way.
 */
import * as cheerio from "cheerio";
import { fetchTrusted, HttpError } from "../../lib/http.js";

export type ChannelPost = {
  id: number;
  url: string;
  text: string;
  imageUrls: string[];
  postedAt: Date | null;
};

export type ChannelPage = { title: string | null; posts: ChannelPost[] };

const CHANNEL_RE = /^[a-zA-Z][a-zA-Z0-9_]{3,31}$/;

export function isValidChannel(handle: string): boolean {
  return CHANNEL_RE.test(handle);
}

/** Accepts "@name", "name", "t.me/name", "https://t.me/s/name" and returns "name". */
export function parseChannelHandle(input: string): string | null {
  const m = input.trim().match(/^(?:https?:\/\/)?(?:t\.me\/(?:s\/)?|@)?([a-zA-Z][a-zA-Z0-9_]{3,31})\/?$/);
  return m ? m[1]! : null;
}

/** Parses "https://t.me/channel/123" or "t.me/s/channel/123". */
export function parsePostLink(input: string): { channel: string; postId: number } | null {
  const m = input.trim().match(/^(?:https?:\/\/)?t\.me\/(?:s\/)?([a-zA-Z][a-zA-Z0-9_]{3,31})\/(\d+)/);
  return m ? { channel: m[1]!, postId: Number(m[2]) } : null;
}

export function parseChannelPage(html: string, channel: string): ChannelPage {
  const $ = cheerio.load(html);
  const title = $(".tgme_channel_info_header_title").first().text().trim() || null;
  const posts: ChannelPost[] = [];
  $(".tgme_widget_message[data-post]").each((_, el) => {
    const node = $(el);
    const dataPost = node.attr("data-post") ?? "";
    const [postChannel, idStr] = dataPost.split("/");
    const id = Number(idStr);
    if (!postChannel || !Number.isInteger(id) || postChannel.toLowerCase() !== channel.toLowerCase()) return;

    const textNode = node.find(".tgme_widget_message_text").first().clone();
    // Keep links: anchors whose visible text hides the target (e.g. "Apply here") get the URL appended.
    textNode.find("a[href]").each((__, a) => {
      const anchor = $(a);
      const href = anchor.attr("href") ?? "";
      const label = anchor.text().trim();
      if (href.startsWith("?q=")) return; // hashtag search links
      if (/^(https?:|mailto:|tel:)/.test(href) && !href.includes(label.replace(/^@/, ""))) {
        anchor.replaceWith(`${label} (${href.replace(/^(mailto|tel):/, "")})`);
      }
    });
    textNode.find("br").replaceWith("\n");
    textNode.find("i.emoji").each((__, e) => {
      const emoji = $(e);
      emoji.replaceWith(emoji.text());
    });
    const text = textNode
      .text()
      .replace(/\n{3,}/g, "\n\n")
      .trim();

    const imageUrls: string[] = [];
    node.find(".tgme_widget_message_photo_wrap").each((__, p) => {
      const style = $(p).attr("style") ?? "";
      const m = style.match(/background-image:url\('([^']+)'\)/);
      if (m) imageUrls.push(m[1]!.startsWith("//") ? `https:${m[1]}` : m[1]!);
    });

    const datetime = node.find(".tgme_widget_message_date time").attr("datetime");
    const postedAt = datetime ? new Date(datetime) : null;
    if (!text && imageUrls.length === 0) return;
    posts.push({
      id,
      url: `https://t.me/${postChannel}/${id}`,
      text,
      imageUrls,
      postedAt: postedAt && !Number.isNaN(postedAt.getTime()) ? postedAt : null,
    });
  });
  return { title, posts };
}

/**
 * Returns posts newer than `afterId` (oldest first). Walks back page by page, up to `maxPages`.
 * On a first run (afterId = null) only the latest page is taken, to avoid flooding with old posts.
 */
export async function fetchChannelPosts(channel: string, afterId: number | null, maxPages = 5): Promise<ChannelPage> {
  if (!isValidChannel(channel)) throw new HttpError(`Invalid channel name: ${channel}`);
  const collected = new Map<number, ChannelPost>();
  let title: string | null = null;
  let before: number | null = null;
  const pages = afterId === null ? 1 : maxPages;
  for (let i = 0; i < pages; i++) {
    const url = `https://t.me/s/${channel}${before ? `?before=${before}` : ""}`;
    const res = await fetchTrusted(url, { timeoutMs: 20_000 });
    if (res.status !== 200) throw new HttpError(`t.me returned ${res.status} for ${channel}`, res.status);
    const page = parseChannelPage(res.body.toString("utf8"), channel);
    title ??= page.title;
    if (page.posts.length === 0) break;
    for (const post of page.posts) if (afterId === null || post.id > afterId) collected.set(post.id, post);
    const oldest = Math.min(...page.posts.map((p) => p.id));
    if (afterId !== null && oldest <= afterId + 1) break;
    before = oldest;
  }
  return { title, posts: [...collected.values()].sort((a, b) => a.id - b.id) };
}
