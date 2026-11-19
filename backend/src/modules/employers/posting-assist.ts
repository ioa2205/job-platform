/**
 * The writing assistant's state on a posting (HIRING_PLAN.md H2): suggested lines waiting for Keep or Remove, notes
 * about what a draft left out, and the cached check. Suggested lines are stored by text, so editing or moving other
 * lines never attaches "Suggested" to the wrong one; a suggested line the employer rewrote is theirs.
 */
import { z } from "zod";
import type { PostingAssist, PostingContent, SuggestedField } from "../../db/schema.js";
import { currentCheck, shownSuggestions } from "./assistant/check.js";

export const SUGGESTED_FIELDS = ["responsibilities", "mustHaves", "niceToHaves"] as const satisfies readonly SuggestedField[];

type WithAssist = { content: PostingContent; assist: PostingAssist | null };

/** Suggested lines still in the content, with where they are now. */
export function openSuggested(p: WithAssist): Array<{ field: SuggestedField; index: number; text: string }> {
  const out: Array<{ field: SuggestedField; index: number; text: string }> = [];
  for (const s of p.assist?.suggested ?? []) {
    const index = (p.content[s.field] ?? []).indexOf(s.text);
    if (index >= 0 && !out.some((o) => o.field === s.field && o.index === index)) out.push({ field: s.field, index, text: s.text });
  }
  return out.sort((a, b) => SUGGESTED_FIELDS.indexOf(a.field) - SUGGESTED_FIELDS.indexOf(b.field) || a.index - b.index);
}

/** `assist` for new content: suggested lines that are gone (removed or rewritten) are dropped. */
export function assistFor(assist: PostingAssist | null, content: PostingContent): PostingAssist | null {
  if (!assist) return null;
  const suggested = openSuggested({ content, assist }).map(({ field, text }) => ({ field, text }));
  return { ...assist, suggested };
}

const Severity = z.enum(["important", "improve"]);

export const SuggestionOut = z.object({
  id: z.string(),
  code: z.string(),
  field: z.string(),
  index: z.number().int().optional(),
  severity: Severity,
  // The model's words for model codes; null for rule codes, which the client words from `code` and `params`.
  message: z.string().nullable(),
  replacement: z.string().nullable().optional(),
  params: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
});

export const CheckOut = z.object({
  suggestions: z.array(SuggestionOut),
  // How the model part went: done, or why only the rule codes ran.
  ai: z.enum(["done", "unavailable", "budget_exceeded", "failed"]),
  checkedAt: z.string(),
});

export const AssistOut = z.object({
  suggested: z.array(z.object({ field: z.enum(SUGGESTED_FIELDS), index: z.number().int(), text: z.string() })),
  leftOut: z.array(z.object({ code: z.literal("exclusionary"), text: z.string() })),
  // The check of the current content; null before the first check and after any change.
  check: CheckOut.nullable(),
});

export function checkOut(check: NonNullable<PostingAssist["check"]>) {
  return { suggestions: shownSuggestions(check), ai: check.ai, checkedAt: check.checkedAt };
}

export function assistOut(p: WithAssist) {
  const check = currentCheck(p);
  return { suggested: openSuggested(p), leftOut: p.assist?.leftOut ?? [], check: check ? checkOut(check) : null };
}
