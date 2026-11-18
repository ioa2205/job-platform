/**
 * What a CV mentions of a vacancy's skills and languages (EMPLOYER_ADMIN_PLAN.md M5 step 6). Pure and database-free.
 *
 * A skill is "mentioned" when the CV lists the same skill under any spelling the dictionary knows ("1С" / "1C",
 * "Эксель" / "Excel"), or when its written form appears as a whole word anywhere in the CV. Anything else is
 * "not mentioned", which never means the person lacks it (section 3.3). There is no score and no percentage.
 */
import type { ApplicationMaterials, Coverage } from "../../db/schema.js";
import { canonicalSkill, findSkills } from "../../lib/skills.js";
import { normalize } from "../../lib/text.js";

type Cv = ApplicationMaterials["cv"];
type Entry = { bullets: Array<{ text: string }>; title?: string };

function entryTexts(entries: Entry[] | undefined): string[] {
  return (entries ?? []).flatMap((e) => [e.title ?? "", ...e.bullets.map((b) => b.text)]);
}

function wholeWord(term: string, text: string): boolean {
  const n = normalize(term);
  if (!n) return false;
  const escaped = n.replace(/[.*+?^${}()|[\]\\#]/g, "\\$&");
  return new RegExp(`(^|[\\s,/(])${escaped}(?=$|[\\s,/)])`).test(` ${text} `);
}

function split(wanted: string[], texts: string[], listed: string[]) {
  const text = normalize(texts.join("\n"));
  const known = new Set([...listed.map((s) => normalize(canonicalSkill(s))), ...findSkills(texts.join("\n")).map((s) => normalize(s))]);
  const mentioned: string[] = [];
  const notMentioned: string[] = [];
  const seen = new Set<string>();
  for (const raw of wanted) {
    const term = raw.trim();
    const key = normalize(canonicalSkill(term));
    if (!term || seen.has(key)) continue;
    seen.add(key);
    (known.has(key) || wholeWord(term, text) ? mentioned : notMentioned).push(term);
  }
  return { mentioned, notMentioned };
}

export function coverageOf(vacancy: { skills: string[]; languagesRequired: string[] }, cv: Cv): Coverage {
  const cvTexts = [
    cv.headline ?? "",
    cv.summary?.text ?? "",
    ...cv.skills.map((s) => s.text),
    ...entryTexts(cv.experience),
    ...entryTexts(cv.projects),
    ...entryTexts(cv.volunteering),
    ...(cv.achievements ?? []).map((a) => a.text),
    ...cv.certificates.map((c) => c.text),
    ...cv.education.flatMap((e) => [e.text, e.title ?? "", ...(e.details ?? [])]),
  ];
  const languageTexts = cv.languages.map((l) => l.text);
  return {
    skills: split(
      vacancy.skills,
      cvTexts,
      cv.skills.map((s) => s.text),
    ),
    languages: split(vacancy.languagesRequired, languageTexts, languageTexts),
  };
}
