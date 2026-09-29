import type { Fact } from "@/api/types";

export interface FactGroups {
  experience: Fact[];
  skills: Fact[];
  languages: Fact[];
  other: Fact[];
}

/** What "Is this right?" shows: everything not rejected, grouped the way a CV reads. */
export function groupFacts(facts: Fact[]): FactGroups {
  const groups: FactGroups = { experience: [], skills: [], languages: [], other: [] };
  for (const fact of facts) {
    if (fact.status === "rejected") continue;
    if (fact.kind === "experience") groups.experience.push(fact);
    else if (fact.kind === "skill") groups.skills.push(fact);
    else if (fact.kind === "language") groups.languages.push(fact);
    else if (fact.kind === "summary" && !fact.text.trim() && typeof fact.data.totalYears !== "number") continue;
    else groups.other.push(fact);
  }
  return groups;
}

const str = (value: unknown): string | null => (typeof value === "string" && value.trim() ? value.trim() : null);

export interface Job {
  title: string;
  company: string | null;
  start: string | null;
  end: string | null;
  current: boolean;
}

/** A job as the CV reader stored it; older or hand-made facts fall back to the text's first line. */
export function jobOf(fact: Fact): Job {
  return {
    title: str(fact.data.title) ?? fact.text.split("\n")[0]!,
    company: str(fact.data.company),
    start: str(fact.data.start),
    end: str(fact.data.end),
    current: fact.data.current === true,
  };
}

/** "2022 – 2024", "2024 – now"; empty when the CV gave no dates. */
export function periodOf(job: Job, now: string): string {
  const year = (value: string | null) => value?.slice(0, 4) ?? "?";
  if (!job.start && !job.end && !job.current) return "";
  return `${year(job.start)} – ${job.current ? now : year(job.end)}`;
}

/** The text the rest of the system reads for a job (same shape the CV reader writes). */
export function jobText(job: Job, description: string | null): string {
  const range = job.start || job.end ? ` (${job.start ?? "?"} – ${job.current ? "…" : (job.end ?? "?")})` : "";
  return `${job.title}${job.company ? ` — ${job.company}` : ""}${range}${description ? `\n${description}` : ""}`;
}

/** Keep imported descriptions and older bullet-only entries editable without losing either. */
export function descriptionOf(fact: Fact): string {
  const description = str(fact.data.description) ?? fact.text.split("\n").slice(1).join("\n").trim();
  const bullets = Array.isArray(fact.data.bullets) ? fact.data.bullets.filter((item): item is string => typeof item === "string") : [];
  return [description, ...bullets.filter((item) => item.trim() && !description.includes(item.trim()))].filter(Boolean).join("\n");
}

/** "Russian · B2" from the reader's data, else the text as written. */
export function languageLabel(fact: Fact): string {
  const language = str(fact.data.language);
  const level = str(fact.data.level);
  return language ? (level ? `${language} · ${level}` : language) : fact.text;
}

/** Questions from the CV reader that no saved answer covers yet. */
export function openQuestions(questions: string[], facts: Fact[]): string[] {
  const answered = new Set(facts.map((fact) => str(fact.data.question)).filter(Boolean));
  return questions.filter((question) => !answered.has(question));
}
