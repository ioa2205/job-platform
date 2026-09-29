import type { Fact } from "@/api/types";
import { jobOf } from "./facts";

export interface Suggestions {
  roles: string[];
  cities: string[];
  /** The current employer: most people don't want their application landing there. */
  employer: string | null;
}

const short = (value: string | null | undefined, max: number) => (value && value.trim().length <= max ? value.trim() : null);

/** First guesses for "What should I look for?", taken only from facts the candidate kept. */
export function suggestFromFacts(facts: Fact[]): Suggestions {
  const kept = facts.filter((fact) => fact.status !== "rejected");
  const jobs = kept.filter((fact) => fact.kind === "experience").map(jobOf);
  const current = jobs.find((job) => job.current);
  // Newest first: current job, then the latest start date.
  const byRecent = [...jobs].sort((a, b) => Number(b.current) - Number(a.current) || (b.start ?? "").localeCompare(a.start ?? ""));
  const headline = short(kept.find((fact) => fact.kind === "headline")?.text, 60);

  const roles: string[] = [];
  for (const title of [...byRecent.map((job) => job.title), headline]) {
    const role = short(title, 60);
    if (role && !roles.some((existing) => existing.toLowerCase() === role.toLowerCase())) roles.push(role);
    if (roles.length === 2) break;
  }

  const location = kept.find((fact) => fact.kind === "location");
  const city = short(typeof location?.data.city === "string" ? location.data.city : location?.text, 40);

  return { roles, cities: city ? [city] : [], employer: short(current?.company, 100) };
}

/** "12000000" → "12 000 000" (the grouping Uzbek and Russian readers expect). */
export function groupDigits(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, " ");
}

/** Whatever was typed → digits only, without leading zeros, at most 11 digits. */
export function salaryDigits(input: string): string {
  return input
    .replace(/\D/g, "")
    .replace(/^0+(?=\d)/, "")
    .slice(0, 11);
}

/** Adds a value unless it's already there (ignoring case). */
export function addUnique(list: string[], value: string): string[] {
  return list.some((item) => item.toLowerCase() === value.toLowerCase()) ? list : [...list, value];
}
