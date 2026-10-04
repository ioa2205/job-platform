import { randomUUID } from "node:crypto";
import { aiProvider } from "../../ai/index.js";
import { config } from "../../config.js";
import { sqlClient as sql } from "../../db/client.js";
import { sha256 } from "../../lib/crypto.js";
import { EXTRACTION_VERSION, type ExtractionResult, type ListingInput } from "./extract.js";

export class ExtractionBusy extends Error {}

export function extractionKey(input: ListingInput): string {
  // Keep case, punctuation, line breaks, numbers, contacts and image bytes; normalize only harmless formatting.
  const text = input.text
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => line.replace(/[ \t]+$/g, ""))
    .join("\n")
    .trim();
  const images = input.images.filter((p) => p.type !== "text").map((p) => sha256(JSON.stringify(p)));
  const provider = aiProvider();
  return sha256(JSON.stringify([EXTRACTION_VERSION, provider?.name, provider?.modelFor("fast"), provider?.modelFor("main"), text, images]));
}

export async function cachedExtraction(
  input: ListingInput,
  generate: () => Promise<ExtractionResult>,
): Promise<{ result: ExtractionResult; hit: boolean }> {
  if (!config.VACANCY_EXTRACTION_CACHE || !aiProvider()) return { result: await generate(), hit: false };
  const key = extractionKey(input);
  const owner = randomUUID();
  await sql`insert into extraction_cache (key) values (${key}) on conflict do nothing`;
  const [cached] = await sql<{ result: ExtractionResult | null }[]>`select result from extraction_cache where key=${key}`;
  if (cached?.result) return { result: hydrate(typeof cached.result === "string" ? JSON.parse(cached.result) : cached.result), hit: true };
  const claimed = await sql`update extraction_cache set owner=${owner},lease_until=now()+interval '10 minutes'
    where key=${key} and result is null and (lease_until is null or lease_until<now()) returning key`;
  if (!claimed.length) throw new ExtractionBusy("This post is being processed by another worker");
  try {
    const result = await generate();
    // Cache before downstream persistence. A failed merge/match can reuse the already paid result.
    if (result.extractedBy !== "heuristic")
      await sql`update extraction_cache set result=${JSON.stringify(result)}::jsonb,owner=null,lease_until=null where key=${key} and owner=${owner}`;
    return { result, hit: false };
  } finally {
    await sql`update extraction_cache set owner=null,lease_until=null where key=${key} and owner=${owner}`;
  }
}

function hydrate(result: ExtractionResult): ExtractionResult {
  return { ...result, vacancies: result.vacancies.map((v) => ({ ...v, deadline: v.deadline ? new Date(v.deadline) : null })) };
}
