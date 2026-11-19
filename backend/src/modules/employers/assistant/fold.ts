/**
 * Text folding shared by the assistant's checks (HIRING_PLAN.md H0): the same words written with a different
 * apostrophe, case, dash, accent encoding or spacing compare equal, and every folded character remembers where it
 * came from, so a match can be reported as a span of the original text.
 */

/** ʻ ‘ ’ ʼ ' ` ´ ′ — every apostrophe people type in Uzbek Latin (o‘, g‘, ʼ). */
const APOSTROPHES = /[\u02BB\u02BC\u2018\u2019\u0060\u00B4\u2032']/;
/** Hyphens and dashes. */
const DASHES = /[\u2010-\u2015\u2212-]/;
/** Characters with no width that could hide text from a reader but not from a model. */
const INVISIBLE = /[\u00AD\u200B-\u200F\u2060\uFEFF]/;
const COMBINING = /\p{M}/u;

export type Folded = {
  /** Lower case, one kind of apostrophe and dash, runs of whitespace as one space, invisible characters removed. */
  text: string;
  /** For each character of `text`: where its source starts in the original. */
  start: number[];
  /** For each character of `text`: where its source ends in the original (exclusive). */
  end: number[];
};

export function fold(original: string): Folded {
  let text = "";
  const start: number[] = [];
  const end: number[] = [];
  let pendingSpace = -1;
  const push = (chars: string, from: number, to: number) => {
    for (const c of chars) {
      text += c;
      start.push(from);
      end.push(to);
    }
  };
  for (let i = 0; i < original.length; i++) {
    const ch = original[i]!;
    if (INVISIBLE.test(ch)) continue;
    if (/\s/.test(ch)) {
      if (pendingSpace < 0) pendingSpace = i;
      continue;
    }
    if (pendingSpace >= 0) {
      if (text.length) push(" ", pendingSpace, pendingSpace + 1);
      pendingSpace = -1;
    }
    // A decomposed accent (e + ◌́) joins the letter before it, so both encodings fold to the same character.
    if (COMBINING.test(ch) && text.length) {
      const composed = (text[text.length - 1]! + ch).normalize("NFC");
      if (composed.length === 1) {
        text = text.slice(0, -1) + composed.toLowerCase();
        end[end.length - 1] = i + 1;
        continue;
      }
    }
    // Astral characters (emoji) take two code units; keep them together.
    const unit = ch >= "\uD800" && ch <= "\uDBFF" && i + 1 < original.length ? original.slice(i, i + 2) : ch;
    const mapped = APOSTROPHES.test(unit) ? "'" : DASHES.test(unit) ? "-" : unit.normalize("NFC").toLowerCase();
    push(mapped, i, i + unit.length);
    i += unit.length - 1;
  }
  return { text, start, end };
}

/** Just the folded text, for comparisons that need no span. */
export function foldText(original: string): string {
  return fold(original).text;
}

/** The original span for a match in folded text (`to` exclusive). */
export function originalSpan(folded: Folded, from: number, to: number): { start: number; end: number } {
  return { start: folded.start[from]!, end: folded.end[to - 1]! };
}

/**
 * Wraps a pattern so it starts at a word boundary in any script. JavaScript's `\b` only knows ASCII letters, so
 * Cyrillic and Uzbek words need lookarounds on Unicode letters. Suffixes stay allowed (Uzbek and Russian endings).
 */
export function wordStart(source: string): string {
  return `(?<![\\p{L}\\p{N}])(?:${source})`;
}

/** A whole word: no letter or digit right before or right after. */
export function wholeWord(source: string): string {
  return `(?<![\\p{L}\\p{N}])(?:${source})(?![\\p{L}\\p{N}])`;
}
