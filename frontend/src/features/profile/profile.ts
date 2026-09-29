import type { CvReview, Fact } from "@/api/types";

const value = (input: unknown): string | null => (typeof input === "string" && input.trim() ? input.trim() : null);

/** Compact line beneath the candidate's name, using confirmed facts only. */
export function profileSummary(facts: Fact[], yearsLabel: (years: number) => string): string {
  const confirmed = facts.filter((fact) => fact.status === "confirmed");
  const headline = confirmed.find((fact) => fact.kind === "headline")?.text;
  const years = confirmed.find((fact) => fact.kind === "summary")?.data.totalYears;
  const city = confirmed.find((fact) => fact.kind === "location");
  return [headline?.trim(), typeof years === "number" ? yearsLabel(years) : null, city && (value(city.data.city) ?? city.text.trim())]
    .filter(Boolean)
    .join(" · ");
}

export function sourceLabel(fact: Fact): { source: Fact["source"]; at: string | null } {
  return { source: fact.source, at: fact.source === "cv" ? null : fact.createdAt };
}

export function reviewAction(item: CvReview["items"][number]): "edit" | "add" | "confirm" | null {
  if (item.code === "confirm_suggested_facts") return "confirm";
  if (item.factId) return "edit";
  if (item.code.startsWith("add_")) return "add";
  return null;
}
