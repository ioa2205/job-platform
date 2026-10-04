/**
 * Builds or extends the extraction evaluation set (eval/vacancies.jsonl) from public posts of the seeded
 * Telegram channels. Contacts are anonymized before anything is stored or labeled. Each new case is labeled by
 * Gemini Flash with more thinking than production extraction, and marked "reviewed": false until a person
 * checks it (see eval/README.md). The owner's rule: Gemini Flash models only, never Pro.
 *
 *   pnpm eval:build [--per-channel 30] [--labeler gemini-3.8-flash]
 *
 * Costs money: every new case is one call to the labeler model.
 */
import path from "node:path";
import { parseArgs } from "node:util";
import { createProvider, setAiProvider, type AiProvider } from "../ai/index.js";
import { config } from "../config.js";
import { sqlClient } from "../db/client.js";
import { SEED_CHANNELS } from "../db/seed.js";
import { readCases, toEvalVacancy, writeCases, type EvalCase } from "../eval/extraction.js";
import { fetchTrusted } from "../lib/http.js";
import { anonymizeContacts, detectLanguage } from "../lib/text.js";
import { parseChannelPage, type ChannelPost } from "../modules/sources/telegram.js";
import { extractVacancies } from "../modules/vacancies/extract.js";
import { loadImages } from "../modules/vacancies/pipeline.js";

const { values: args } = parseArgs({
  options: {
    "per-channel": { type: "string", default: "30" },
    labeler: { type: "string", default: "gemini-3.8-flash" },
    file: { type: "string", default: "eval/vacancies.jsonl" },
  },
});
const perChannel = Number(args["per-channel"]);
const file = path.resolve(args.file);
const channels = new Set(SEED_CHANNELS.map((c) => c.handle.toLowerCase()));

const base = createProvider({ ...config, AI_MODEL: args.labeler, AI_MODEL_FAST: args.labeler });
if (!base) throw new Error("Labeling needs an AI provider; set a key in .env");
// Labels use the "main" tier (more thinking) so they are stronger than the extraction they grade.
const labeler: AiProvider = {
  name: base.name,
  supportsImages: base.supportsImages,
  supportsPdf: base.supportsPdf,
  modelFor: (tier) => base.modelFor(tier),
  countInputTokens: base.countInputTokens ? (req) => base.countInputTokens!({ ...req, tier: "main" }) : undefined,
  generateObject: (req) => base.generateObject({ ...req, tier: "main", reasoning: "medium" }),
};
setAiProvider(labeler);

/** Older posts, page by page, beyond what the collector keeps. */
async function recentPosts(channel: string, wanted: number): Promise<ChannelPost[]> {
  const posts: ChannelPost[] = [];
  let before: number | null = null;
  for (let page = 0; page < 10 && posts.length < wanted; page++) {
    const res = await fetchTrusted(`https://t.me/s/${channel}${before ? `?before=${before}` : ""}`, { timeoutMs: 20_000 });
    const parsed = parseChannelPage(res.body.toString("utf8"), channel);
    if (!parsed.posts.length) break;
    posts.push(...parsed.posts.filter((p) => p.text.trim() || p.imageUrls.length));
    before = Math.min(...parsed.posts.map((p) => p.id));
  }
  return posts.slice(0, wanted);
}

const cases = readCases(file);
const known = new Set(cases.map((c) => c.id));
let added = 0;
for (const { handle } of SEED_CHANNELS) {
  const posts = await recentPosts(handle, perChannel);
  for (const post of posts) {
    const id = `tg:${handle.toLowerCase()}/${post.id}`;
    if (known.has(id)) continue;
    const text = anonymizeContacts(post.text, channels);
    const needsImages = text.trim().length < 300 && post.imageUrls.length > 0;
    const images = needsImages ? await loadImages(post.imageUrls) : [];
    try {
      const result = await extractVacancies({ text, images, url: post.url }, null, { scope: "evaluation", reason: "evaluation_label" });
      const own = new Set([...channels, handle.toLowerCase()]);
      cases.push({
        id,
        url: post.url,
        channel: handle,
        language: detectLanguage(text),
        text,
        images: needsImages ? post.imageUrls.slice(0, 3) : [],
        expected: { kind: result.kind, vacancies: result.vacancies.map((v) => toEvalVacancy(v, own)) },
        labeledBy: result.extractedBy,
        reviewed: false,
      } satisfies EvalCase);
      known.add(id);
      added++;
      // Save as we go: labeling costs money and a crash should not lose it.
      if (added % 10 === 0) writeCases(file, cases);
    } catch (err) {
      console.log(`${id}: ${(err as Error).message}`);
    }
  }
  console.log(`${handle}: ${posts.length} posts checked`);
}
writeCases(file, cases);
console.log(`Added ${added} cases; ${cases.length} in ${args.file}`);
await sqlClient.end();
