/**
 * "What changed" between the candidate's base profile and a tailored CV, so the preview shows only the
 * differences instead of asking them to re-approve facts they already confirmed (PLAN.md M2).
 */
import type { ApplicationMaterials, MaterialsCheck, facts } from "../../db/schema.js";
import { canonicalSkill } from "../../lib/skills.js";
import { normalize } from "../../lib/text.js";

type FactRow = typeof facts.$inferSelect;

export type MaterialChanges = {
  summaryTailored: boolean;
  experienceIncluded: number;
  experienceLeftOut: Array<{ factId: string; title: string }>;
  bulletsRewritten: number;
  skillsShown: number;
  skillsLeftOut: string[];
  removedClaims: number;
};

export function describeChanges(materials: ApplicationMaterials, confirmed: FactRow[], check: MaterialsCheck | null): MaterialChanges {
  const cv = materials.cv;
  const included = new Set(cv.experience.map((e) => e.factId));
  const experience = confirmed.filter((f) => f.kind === "experience");
  const factText = new Map(
    confirmed.map((f) => [f.id, normalize(`${f.text} ${typeof f.data.description === "string" ? f.data.description : ""}`)]),
  );
  let rewritten = 0;
  for (const e of cv.experience) {
    for (const b of e.bullets) {
      // A bullet is "rewritten" when its wording does not appear in the facts it cites.
      const source = b.factIds.map((id) => factText.get(id) ?? "").join(" ");
      if (!source.includes(normalize(b.text))) rewritten++;
    }
  }
  const shown = new Set(cv.skills.map((s) => normalize(canonicalSkill(s.text))));
  const skills = confirmed.filter((f) => f.kind === "skill").map((f) => canonicalSkill(String(f.data.name ?? f.text)));
  return {
    summaryTailored: !!cv.summary && !confirmed.some((f) => f.kind === "summary" && normalize(f.text) === normalize(cv.summary!.text)),
    experienceIncluded: cv.experience.length,
    experienceLeftOut: experience.filter((f) => !included.has(f.id)).map((f) => ({ factId: f.id, title: String(f.data.title ?? f.text) })),
    bulletsRewritten: rewritten,
    skillsShown: cv.skills.length,
    skillsLeftOut: skills.filter((s) => !shown.has(normalize(s))),
    removedClaims: check?.removed.length ?? 0,
  };
}
