/**
 * CV quality review: concrete, checkable suggestions about the candidate's confirmed profile (the fact bank the
 * CVs are built from). Suggestions are codes with parameters, worded by each screen in the candidate's
 * language; the candidate acts on them by editing or adding facts, so nothing changes without them.
 */
import { and, eq, ne } from "drizzle-orm";
import { db } from "../../db/client.js";
import { facts, type MatchNote } from "../../db/schema.js";

type FactRow = typeof facts.$inferSelect;

export type ReviewItem = MatchNote & { severity: "important" | "suggestion"; factId?: string };

const monthOf = (value: unknown): number | null => {
  if (typeof value !== "string") return null;
  const m = /^(\d{4})(?:-(\d{1,2}))?/.exec(value);
  return m ? Number(m[1]) * 12 + (m[2] ? Number(m[2]) - 1 : 0) : null;
};

const describes = (f: FactRow) =>
  [typeof f.data.description === "string" ? f.data.description : "", ...(Array.isArray(f.data.bullets) ? f.data.bullets.map(String) : [])]
    .join(" ")
    .trim();

export function reviewFacts(all: FactRow[], now = new Date()): { score: number; items: ReviewItem[] } {
  const confirmed = all.filter((f) => f.status === "confirmed");
  const by = (kind: FactRow["kind"]) => confirmed.filter((f) => f.kind === kind);
  const items: ReviewItem[] = [];
  const experience = by("experience");

  const waiting = all.filter((f) => f.status === "suggested").length;
  if (waiting) items.push({ code: "confirm_suggested_facts", params: { count: waiting }, severity: "important" });
  if (!by("contact").length) items.push({ code: "add_contact", severity: "important" });
  if (!experience.length) items.push({ code: "add_experience", severity: "important" });
  if (!by("summary").length && !by("headline").length) items.push({ code: "add_summary", severity: "important" });

  for (const f of experience) {
    const title = String(f.data.title ?? f.text).slice(0, 80);
    if (monthOf(f.data.start) === null)
      items.push({ code: "experience_dates_missing", params: { title }, factId: f.id, severity: "important" });
    const text = describes(f);
    if (text.length < 40) items.push({ code: "experience_description_missing", params: { title }, factId: f.id, severity: "suggestion" });
    else if (!/\d/.test(text)) items.push({ code: "experience_add_results", params: { title }, factId: f.id, severity: "suggestion" });
  }

  // Gaps longer than six months between jobs are worth a line of explanation.
  const ranges = experience
    .map((f) => ({
      start: monthOf(f.data.start),
      end: f.data.current === true || !f.data.end ? now.getFullYear() * 12 + now.getMonth() : monthOf(f.data.end),
    }))
    .filter((r): r is { start: number; end: number } => r.start !== null && r.end !== null)
    .sort((a, b) => a.start - b.start);
  let reach = ranges[0]?.end ?? null;
  for (const r of ranges.slice(1)) {
    if (reach !== null && r.start - reach > 6) {
      const fmt = (m: number) => `${Math.floor(m / 12)}-${String((m % 12) + 1).padStart(2, "0")}`;
      items.push({ code: "explain_gap", params: { from: fmt(reach), to: fmt(r.start) }, severity: "suggestion" });
    }
    reach = Math.max(reach ?? 0, r.end);
  }

  if (by("skill").length < 5) items.push({ code: "add_skills", params: { have: by("skill").length }, severity: "suggestion" });
  if (!by("language").length) items.push({ code: "add_languages", severity: "suggestion" });
  if (!by("education").length) items.push({ code: "add_education", severity: "suggestion" });
  if (!by("achievement").length && experience.length) items.push({ code: "add_achievement", severity: "suggestion" });

  const penalty = items.reduce((sum, i) => sum + (i.severity === "important" ? 15 : 5), 0);
  return { score: Math.max(0, 100 - penalty), items };
}

export async function reviewProfile(userId: string) {
  const rows = await db
    .select()
    .from(facts)
    .where(and(eq(facts.userId, userId), ne(facts.status, "rejected")));
  return reviewFacts(rows);
}
