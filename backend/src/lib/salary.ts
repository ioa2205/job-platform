/**
 * Salary parsing for Uzbek, Russian and English job posts, e.g.
 *   "Maosh: 5-7 mln so'm", "Зарплата от 3 000 000 сум", "$800 – $1200", "до 10 млн",
 *   "Oylik: kelishilgan holda", "100$+", "500 000 so'm kuniga".
 */
import type { Currency, SalaryPeriod } from "../db/schema.js";
import { stripPhones, transliterate } from "./text.js";

export type ParsedSalary = {
  min: number | null;
  max: number | null;
  currency: Currency | null;
  period: SalaryPeriod | null;
  negotiable: boolean;
  text: string | null;
};

const EMPTY: ParsedSalary = { min: null, max: null, currency: null, period: null, negotiable: false, text: null };

// Lines that talk about pay. Written in transliterated (Latin) form; see text.ts.
const SALARY_LINE =
  /(maosh|oylik|ish haqi|ish haqqi|narxi|zarplat|z\/p|\bzp\b|oklad|doxod|salary|pay\b|\$|usd|so['‘’ʻ]?m|\bsum\b|mln|million|💰|💵|💸)/i;

const NEGOTIABLE =
  /(kelishil|kelishuv|suhbat asosida|suhbatda|dogovor|po itogam sobesedovan|negotiable|obsujdaetsya|kelishgan holda|individual)/i;

const CURRENCIES: Array<[RegExp, Currency]> = [
  [/(\$|usd|dollar|doll|\bu\.?\s?e\b|у\.е)/i, "USD"],
  [/(€|eur|evro|yevro)/i, "EUR"],
  [/(₽|rub|rubl)/i, "RUB"],
  [/(so['‘’ʻ]?m|\bsum\b|\bsum\.|uzs|сум)/i, "UZS"],
];

const PERIODS: Array<[RegExp, SalaryPeriod]> = [
  [/(soatiga|soatbay|v chas|za chas|per hour|\/h\b|\/hour|hourly)/i, "hour"],
  [/(kuniga|kunlik|v den|za den|za smenu|smena uchun|per day|daily|\/day)/i, "day"],
  [/(haftasiga|v nedelyu|per week|weekly)/i, "week"],
  [/(yiliga|v god|per year|annual|yearly)/i, "year"],
  [/(loyiha uchun|za proekt|per project)/i, "project"],
];

// A number with optional thousands separators and optional multiplier word.
const AMOUNT = /(\d{1,3}(?:[ \u00A0.,’']\d{3})+|\d+(?:[.,]\d+)?)\s*(mln|million|milyon|ming|tis|tys|k\b)?/gi;

function toNumber(raw: string, multiplier: string | undefined): number | null {
  let n: number;
  const grouped = /^\d{1,3}(?:[ \u00A0.,’']\d{3})+$/.test(raw);
  if (grouped) n = Number(raw.replace(/[^\d]/g, ""));
  else n = Number(raw.replace(",", "."));
  if (!Number.isFinite(n)) return null;
  const m = multiplier?.toLowerCase();
  if (m && /^(mln|million|milyon)$/.test(m)) n *= 1_000_000;
  else if (m && /^(ming|tis|tys|k)$/.test(m)) n *= 1_000;
  return Math.round(n);
}

function detectCurrency(line: string, amounts: number[]): Currency | null {
  for (const [re, cur] of CURRENCIES) if (re.test(line)) return cur;
  // Amounts in the hundreds of thousands or millions are Uzbek so'm in practice.
  if (amounts.some((a) => a >= 100_000)) return "UZS";
  return null;
}

export function parseSalary(text: string): ParsedSalary {
  const lines = text
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean);
  const candidates = lines.filter((l) => SALARY_LINE.test(transliterate(l)));
  for (const line of candidates) {
    const parsed = parseSalaryLine(line);
    if (parsed.min !== null || parsed.max !== null || parsed.negotiable) return parsed;
  }
  return EMPTY;
}

export function parseSalaryLine(line: string): ParsedSalary {
  const lat = transliterate(stripPhones(line));
  const negotiable = NEGOTIABLE.test(lat);
  const found: Array<{ n: number; yearLike: boolean }> = [];
  for (const m of lat.matchAll(AMOUNT)) {
    const n = toNumber(m[1]!, m[2]);
    if (n === null || n === 0) continue;
    found.push({ n, yearLike: /^(19|20)\d{2}$/.test(m[1]!) && !m[2] });
  }
  let currency = detectCurrency(
    lat,
    found.map((f) => f.n),
  );
  // "5-7 mln" without a currency is so'm.
  if (!currency && /(mln|million|milyon)/i.test(lat)) currency = "UZS";
  // "2024" is a year unless the line is clearly in dollars or euros.
  const amounts = found.filter((f) => !f.yearLike || currency === "USD" || currency === "EUR").map((f) => f.n);

  // In "5-7 mln" the multiplier after the second number applies to the first one too.
  for (let i = 0; i + 1 < amounts.length; i++) {
    const a = amounts[i]!;
    const b = amounts[i + 1]!;
    if (a < 1000 && b >= 1000 && b % 1000 === 0) {
      const scale = b >= 1_000_000 ? 1_000_000 : 1_000;
      if (a * scale <= b) amounts[i] = Math.round(a * scale);
    }
  }
  const plausible = amounts.filter((a) => (currency === "UZS" ? a >= 10_000 : a >= 1));
  if (plausible.length === 0) {
    return negotiable ? { ...EMPTY, negotiable: true, text: line } : EMPTY;
  }

  let period: SalaryPeriod | null = "month";
  for (const [re, p] of PERIODS) if (re.test(lat)) period = p;

  const isFrom = /(\bot\b|\bdan\b|dan boshlab|boshlab|from|\+\s*$|\d\s*\+)/i.test(lat) && !/(\bdo\b|gacha|up to)/i.test(lat);
  const isUpTo = /(\bdo\b|gacha|up to|max)/i.test(lat) && !/(\bot\b|from)/i.test(lat);

  let min: number | null;
  let max: number | null;
  if (plausible.length >= 2) {
    const [a, b] = [plausible[0]!, plausible[1]!];
    min = Math.min(a, b);
    max = Math.max(a, b);
  } else if (isUpTo) {
    min = null;
    max = plausible[0]!;
  } else if (isFrom) {
    min = plausible[0]!;
    max = null;
  } else {
    min = plausible[0]!;
    max = plausible[0]!;
  }
  return { min, max, currency, period, negotiable, text: line };
}

const PERIOD_TO_MONTH: Record<SalaryPeriod, number | null> = {
  month: 1,
  hour: 168, // 8 hours × 21 working days
  day: 22,
  week: 4.33,
  year: 1 / 12,
  project: null,
};

/** Convert an amount to monthly Uzbek so'm so salaries in different forms can be compared. */
export function toMonthlyUzs(
  amount: number | null,
  currency: Currency | null,
  period: SalaryPeriod | null,
  usdUzsRate: number,
): number | null {
  if (amount === null || currency === null) return null;
  const factor = PERIOD_TO_MONTH[period ?? "month"];
  if (factor === null) return null;
  const rates: Record<Currency, number> = {
    UZS: 1,
    USD: usdUzsRate,
    EUR: usdUzsRate * 1.08,
    RUB: usdUzsRate / 90,
  };
  return Math.round(amount * factor * rates[currency]);
}
