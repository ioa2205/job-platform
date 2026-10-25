import type { CvReview, Fact } from "@/api/types";
import { descriptionOf } from "@/features/onboarding/facts";
import { attachProjectLinks } from "@/lib/cv-layout";
import { webLink } from "@/lib/cv-links";

const value = (input: unknown): string | null => (typeof input === "string" && input.trim() ? input.trim() : null);

export function projectOf(fact: Fact) {
  const textOnly = fact.data.textOnly === true;
  return {
    fact,
    title: (!textOnly && value(fact.data.title)) || fact.text.split("\n")[0] || "",
    description: textOnly ? fact.text.split("\n").slice(1).join("\n").trim() : descriptionOf(fact),
    url: value(fact.data.url) ? webLink(String(fact.data.url)) : null,
    period: [value(fact.data.start), fact.data.current === true ? "…" : value(fact.data.end)].filter(Boolean).join(" – "),
  };
}

/** Use the same exact-title/repository associations as the exported CV. Never turn a URL into a claim about skills. */
export function profilePortfolio(facts: Fact[], sourceProjects: { factId: string; url?: string | null }[] = []) {
  const confirmed = facts.filter((fact) => fact.status === "confirmed");
  const contacts = confirmed
    .filter((fact) => fact.kind === "contact")
    .map((fact) => ({
      type: String(fact.data.type ?? "website"),
      value: String(fact.data.value ?? fact.text),
      label: value(fact.data.label) ?? undefined,
    }));
  const projects = confirmed
    .filter((fact) => fact.kind === "project")
    .map((fact) => {
      const project = projectOf(fact);
      const recovered = sourceProjects.find((entry) => entry.factId === fact.id)?.url;
      return { ...project, url: project.url ?? (recovered ? webLink(recovered) : null) };
    });
  const linked = attachProjectLinks({ contacts, experience: [], projects });
  const used = new Set(linked.projects.map((project) => project.url?.replace(/\/$/, "")).filter(Boolean));
  const contactFacts = facts.filter(
    (fact) => fact.kind === "contact" && !used.has(webLink(String(fact.data.value ?? fact.text))?.replace(/\/$/, "")),
  );
  return { projects: linked.projects, contactFacts };
}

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
