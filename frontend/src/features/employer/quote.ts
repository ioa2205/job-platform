/**
 * Finds a checklist quote in the rendered CV (HIRING_PLAN.md H3): case-insensitive, whitespace collapsed, apostrophes
 * and dashes unified, like the backend's `findQuote`. Text in separate elements is joined with a space. Returns a DOM
 * Range, or null when the words are not in the CV (for example, they came from the message).
 */
const APOSTROPHES = /[ʻʼ‘’'`´]/u;
const DASHES = /[‐‑‒–—―−]/u;

function foldChar(c: string): string {
  if (APOSTROPHES.test(c)) return "'";
  if (DASHES.test(c)) return "-";
  // One character in, one out, so offsets stay aligned ("İ".toLowerCase() is two characters).
  return c.toLowerCase()[0] ?? c;
}

export function foldQuote(text: string): string {
  return Array.from(text.replace(/\s+/gu, " ").trim(), foldChar).join("");
}

export function findQuoteRange(root: Node, quote: string): Range | null {
  const needle = foldQuote(quote);
  if (needle.length < 2) return null;
  const doc = root.ownerDocument ?? document;
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const at: { node: Text; offset: number }[] = [];
  let text = "";
  let space = true;
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const node = n as Text;
    if (!space) {
      text += " ";
      at.push({ node, offset: 0 });
      space = true;
    }
    for (let i = 0; i < node.data.length; i++) {
      const c = node.data[i]!;
      if (/\s/u.test(c)) {
        if (space) continue;
        text += " ";
        space = true;
      } else {
        text += foldChar(c);
        space = false;
      }
      at.push({ node, offset: i });
    }
  }
  const index = text.indexOf(needle);
  if (index < 0) return null;
  const start = at[index]!;
  const end = at[index + needle.length - 1]!;
  const range = doc.createRange();
  range.setStart(start.node, start.offset);
  range.setEnd(end.node, Math.min(end.node.data.length, end.offset + 1));
  return range;
}

type Registry = { set: (name: string, value: unknown) => void; delete: (name: string) => void };
type HighlightClass = new (...ranges: Range[]) => unknown;

/**
 * Scrolls the quote into view and highlights it with the CSS Custom Highlight API where the browser has it; elsewhere
 * the paragraph gets a short outline. Never edits the CV's DOM.
 */
export function showQuote(root: HTMLElement | null, quote: string): boolean {
  if (!root) return false;
  const range = findQuoteRange(root, quote);
  if (!range) return false;
  const holder = range.startContainer.parentElement;
  const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  holder?.scrollIntoView?.({ behavior: reduce ? "auto" : "smooth", block: "center" });
  const registry = (globalThis.CSS as unknown as { highlights?: Registry } | undefined)?.highlights;
  const Highlight = (globalThis as unknown as { Highlight?: HighlightClass }).Highlight;
  if (registry && Highlight) registry.set("cv-quote", new Highlight(range));
  else if (holder) {
    holder.setAttribute("data-quote-flash", "");
    window.setTimeout(() => holder.removeAttribute("data-quote-flash"), 2500);
  }
  return true;
}

export function clearQuote() {
  (globalThis.CSS as unknown as { highlights?: Registry } | undefined)?.highlights?.delete("cv-quote");
}
