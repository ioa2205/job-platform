/**
 * Known model prices, in US dollars per million tokens, for cost estimates in the internal view and in
 * evaluation reports. Output prices include thinking tokens. Unknown models return null rather than a guess.
 *
 * Verified on 28 Sep 2026 from https://ai.google.dev/gemini-api/docs/pricing (standard, paid tier, prompts
 * up to 200k tokens). Add a model here when you start using it.
 */
type Price = { input: number; output: number; from?: string };

const PRICES: Record<string, Price[]> = {
  // Introductory price until 31 Dec 2026, then the standard price.
  "gemini-3.8-flash": [
    { input: 0.75, output: 3.75 },
    { from: "2027-01-01", input: 1.5, output: 7.5 },
  ],
  "gemini-3.5-flash": [{ input: 1.5, output: 9 }],
  "gemini-3.5-flash-lite": [{ input: 0.3, output: 2.5 }],
  "gemini-3.1-flash-lite": [{ input: 0.25, output: 1.5 }],
  "gemini-2.5-flash": [{ input: 0.3, output: 2.5 }],
};

export function priceOf(model: string, at = new Date()): Price | null {
  const bare = model.replace(/^[a-z]+:/, "");
  const periods = PRICES[bare];
  if (!periods) return null;
  const day = at.toISOString().slice(0, 10);
  return [...periods].reverse().find((p) => !p.from || p.from <= day) ?? null;
}

export function estimateCostUsd(model: string, inputTokens: number, outputTokens: number, at = new Date()): number | null {
  const p = priceOf(model, at);
  return p ? (inputTokens * p.input + outputTokens * p.output) / 1_000_000 : null;
}
