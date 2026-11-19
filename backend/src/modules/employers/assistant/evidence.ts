/**
 * Quote verification (HIRING_PLAN.md 4.1 step 3, H0). Every statement the assistant makes about a person points to
 * words in what that person sent; code, not the model, checks those words are really there. A quote that is not
 * found is treated as no evidence.
 */
import { fold, originalSpan } from "./fold.js";

/** Shorter quotes ("C#", "uz") would be found by chance and prove nothing. */
export const MIN_QUOTE_CHARS = 4;

export type QuoteSpan = {
  /** Start and end (exclusive) in the original text. */
  start: number;
  end: number;
  /** The words exactly as the person wrote them. */
  text: string;
};

/**
 * Finds a quote in a text: case-insensitive, whitespace collapsed, apostrophes (ʻ ‘ ’ ' `) and dashes unified.
 * Returns the span in the original text, or null when the quote is missing or shorter than 4 characters.
 */
export function findQuote(quote: string, text: string): QuoteSpan | null {
  const needle = fold(quote).text.trim();
  if (needle.length < MIN_QUOTE_CHARS) return null;
  const haystack = fold(text);
  const at = haystack.text.indexOf(needle);
  if (at < 0) return null;
  const { start, end } = originalSpan(haystack, at, at + needle.length);
  return { start, end, text: text.slice(start, end) };
}
