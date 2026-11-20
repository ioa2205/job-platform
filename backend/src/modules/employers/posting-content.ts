/**
 * What an employer writes in a posting (EMPLOYER_ADMIN_PLAN.md M3 → PostingContent), the rules for publishing it,
 * and the checks shown next to the form. Nothing here calls a model.
 */
import { z } from "zod";
import { config } from "../../config.js";
import type { ApplyMethod, PostingContent } from "../../db/schema.js";
import { checkVacancyFlags, SCAM_HIDE_THRESHOLD } from "../../lib/scam.js";
import { canonicalSkill } from "../../lib/skills.js";
import { detectLanguage, normalizePhone } from "../../lib/text.js";
import { toMonthlyUzs } from "../../lib/salary.js";
import type { ExtractedVacancy } from "../vacancies/extract.js";
import { normalizeTelegram } from "./contacts.js";
import { normalizeCity } from "./service.js";
import { PostingQuestionsSchema, questionTexts } from "./questions.js";

export const DEADLINE_MAX_DAYS = 60;
export const SHORT_DESCRIPTION = 300;
/** Must-haves and nice-to-haves (HIRING_PLAN.md H2, 4.1): up to 8 lines each, 200 characters a line. */
export const MAX_CRITERIA = 8;
export const CRITERION_CHARS = 200;

const noNul = (v: string) => !v.includes("\0");
const Text = (max: number) => z.string().trim().max(max).refine(noNul, "Invalid text");
const Item = (max: number) => z.string().trim().min(1).max(max).refine(noNul, "Invalid text");
const Amount = z.number().int().min(0).max(1_000_000_000_000);

export const ExtraContact = z
  .object({ type: z.enum(["phone", "telegram"]), value: z.string().trim().min(1).max(60) })
  .transform((c, ctx) => {
    const value = c.type === "phone" ? normalizePhone(c.value) : normalizeTelegram(c.value);
    if (!value) {
      ctx.addIssue({ code: "custom", message: c.type === "phone" ? "Must be an Uzbek phone number" : "Must be a Telegram username" });
      return z.NEVER;
    }
    return { type: c.type, value };
  });

/**
 * Every field is optional so a draft can be saved half-written; publishing needs `publishProblems` to be empty.
 * Strings are trimmed; employer text is stored and shown as plain text, never as HTML.
 */
export const PostingContentSchema = z
  .object({
    title: Text(120).optional(),
    description: Text(8000).optional(),
    responsibilities: z.array(Item(300)).max(20).optional(),
    // `requirements` is not accepted: the server writes it from these two lists on every save.
    mustHaves: z.array(Item(CRITERION_CHARS)).max(MAX_CRITERIA).optional(),
    niceToHaves: z.array(Item(CRITERION_CHARS)).max(MAX_CRITERIA).optional(),
    benefits: z.array(Item(300)).max(20).optional(),
    skills: z.array(Item(60)).max(30).optional(),
    languagesRequired: z.array(Item(40)).max(6).optional(),
    salaryMin: Amount.nullable().optional(),
    salaryMax: Amount.nullable().optional(),
    salaryCurrency: z.enum(["UZS", "USD", "EUR", "RUB"]).nullable().optional(),
    salaryPeriod: z.enum(["month", "hour", "day", "week", "year", "project"]).nullable().optional(),
    salaryGross: z.boolean().nullable().optional(),
    salaryNegotiable: z.boolean().optional(),
    city: Text(80).nullable().optional(),
    locationText: Text(200).nullable().optional(),
    workFormat: z.enum(["office", "remote", "hybrid"]).nullable().optional(),
    schedule: z.enum(["full_time", "part_time", "shift", "flexible"]).nullable().optional(),
    experienceYearsMin: z.number().min(0).max(50).nullable().optional(),
    deadline: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD")
      .refine((v) => !Number.isNaN(Date.parse(`${v}T00:00:00Z`)), "Invalid date")
      .nullable()
      .optional(),
    extraContacts: z.array(ExtraContact).max(2).optional(),
    // HIRING_PLAN.md H9: up to 3 screening questions; ids are kept on edit and given by the server to new ones.
    questions: PostingQuestionsSchema.optional(),
  })
  .refine((c) => c.salaryMin == null || c.salaryMax == null || c.salaryMax >= c.salaryMin, {
    message: "The maximum salary must not be lower than the minimum",
    path: ["salaryMax"],
  });

/**
 * Normalises what the schema accepted: canonical city names, empty strings as null, and `requirements` written
 * from the must-haves and nice-to-haves, so everything that reads the vacancy keeps working unchanged.
 */
export function cleanContent(input: z.infer<typeof PostingContentSchema>): PostingContent {
  const { requirements: _ignored, ...rest } = input as z.infer<typeof PostingContentSchema> & { requirements?: unknown };
  const out: PostingContent = { ...rest } as PostingContent;
  if (input.city !== undefined) out.city = normalizeCity(input.city) ?? null;
  for (const key of ["locationText"] as const) {
    if (typeof out[key] === "string" && !out[key]!.trim()) out[key] = null;
  }
  return withRequirements(out);
}

/** `requirements = [...mustHaves, ...niceToHaves]`, the one list matching and the job page read. */
export function withRequirements(c: PostingContent): PostingContent {
  return { ...c, requirements: [...(c.mustHaves ?? []), ...(c.niceToHaves ?? [])] };
}

/**
 * An old single list split like the `posting_must_haves` migration: the first 8 lines become must-haves, the next 8
 * nice-to-haves; lines too long for a criterion and anything after 16 come back in `rest`, so nothing is lost.
 */
export function splitRequirements(list: string[]): { mustHaves: string[]; niceToHaves: string[]; rest: string[] } {
  const lines = list.map((s) => s.trim()).filter(Boolean);
  const fit = lines.filter((s) => s.length <= CRITERION_CHARS);
  const rest = [...lines.filter((s) => s.length > CRITERION_CHARS), ...fit.slice(MAX_CRITERIA * 2)];
  return { mustHaves: fit.slice(0, MAX_CRITERIA), niceToHaves: fit.slice(MAX_CRITERIA, MAX_CRITERIA * 2), rest };
}

/** The end of the deadline day in Tashkent, like deadlines read from collected posts. */
export function deadlineDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const d = new Date(`${value}T23:59:59+05:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

export type PublishProblem = "title" | "description" | "salary" | "place" | "deadline";

/**
 * What stops a posting from going live, as field codes. Pay: a number or an explicit "negotiable". Place: a city,
 * or remote work. The deadline must not have passed and is at most 60 days ahead.
 */
export function publishProblems(c: PostingContent, now = new Date()): PublishProblem[] {
  const problems: PublishProblem[] = [];
  if (!c.title || c.title.trim().length < 3) problems.push("title");
  if (!c.description || c.description.trim().length < 50) problems.push("description");
  if (c.salaryMin == null && c.salaryMax == null && !c.salaryNegotiable) problems.push("salary");
  if ((c.salaryMin != null || c.salaryMax != null) && !c.salaryCurrency) problems.push("salary");
  if (!c.city && c.workFormat !== "remote") problems.push("place");
  const deadline = deadlineDate(c.deadline);
  if (deadline && (deadline <= now || deadline.getTime() > now.getTime() + (DEADLINE_MAX_DAYS + 1) * 86_400_000)) {
    problems.push("deadline");
  }
  return [...new Set(problems)];
}

/** Every text a candidate will read, so the scam rules cannot be avoided by writing in a list instead of the description. */
export function visibleText(c: PostingContent): string {
  return [
    c.title,
    c.description,
    ...(c.responsibilities ?? []),
    ...(c.requirements ?? []),
    // Normally the same lines as `requirements`; read too in case a stored row predates the split.
    ...(c.mustHaves ?? []).filter((m) => !(c.requirements ?? []).includes(m)),
    ...(c.niceToHaves ?? []).filter((m) => !(c.requirements ?? []).includes(m)),
    ...(c.benefits ?? []),
    ...(c.skills ?? []),
    ...(c.languagesRequired ?? []),
    c.locationText,
    // H9: candidates read the employer's own questions too.
    ...questionTexts(c.questions),
  ]
    .filter((s): s is string => !!s)
    .join("\n");
}

export function riskOf(c: PostingContent, companyName: string) {
  const monthly = toMonthlyUzs(c.salaryMax ?? c.salaryMin ?? null, c.salaryCurrency ?? null, c.salaryPeriod ?? null, config.USD_UZS_RATE);
  const { flags, score } = checkVacancyFlags({
    text: visibleText(c),
    company: companyName,
    monthlyUzsMax: monthly,
    experienceYearsMin: c.experienceYearsMin ?? null,
    usdUzsRate: config.USD_UZS_RATE,
  });
  return { flags, score, needsReview: flags.some((f) => f.severity === "danger") || score >= SCAM_HIDE_THRESHOLD };
}

export type PostingCheck = "salary_not_stated" | "no_city" | "no_requirements" | "no_responsibilities" | "short_description" | "risk_flags";

/** What a candidate will notice, as codes. Computed without AI on every read. */
export function postingChecks(c: PostingContent, companyName: string): PostingCheck[] {
  const checks: PostingCheck[] = [];
  if (c.salaryMin == null && c.salaryMax == null && !c.salaryNegotiable) checks.push("salary_not_stated");
  if (!c.city && c.workFormat !== "remote") checks.push("no_city");
  if (!c.requirements?.length) checks.push("no_requirements");
  if (!c.responsibilities?.length) checks.push("no_responsibilities");
  if ((c.description?.trim().length ?? 0) < SHORT_DESCRIPTION) checks.push("short_description");
  if (riskOf(c, companyName).flags.some((f) => f.severity !== "info")) checks.push("risk_flags");
  return checks;
}

const unique = <T>(items: T[]) => [...new Set(items)];

/** The posting as a vacancy record for `vacancyValues`, the same shape collection produces. */
export function toVacancy(c: PostingContent, postingId: string, companyName: string): { vacancy: ExtractedVacancy; rawText: string } {
  const title = c.title!.trim();
  const description = c.description!.trim();
  const applyMethods: ApplyMethod[] = [{ type: "platform", value: postingId }, ...(c.extraContacts ?? [])];
  const amount = c.salaryMin != null || c.salaryMax != null;
  return {
    // The stored warning signs and scam score are computed from the same full text as `riskOf`.
    rawText: visibleText(c),
    vacancy: {
      title,
      company: companyName,
      salaryMin: c.salaryMin ?? null,
      salaryMax: c.salaryMax ?? null,
      salaryCurrency: amount ? (c.salaryCurrency ?? null) : null,
      salaryPeriod: amount ? (c.salaryPeriod ?? "month") : null,
      salaryGross: c.salaryGross ?? null,
      salaryNegotiable: c.salaryNegotiable ?? false,
      salaryText: null,
      city: c.city ?? null,
      locationText: c.locationText ?? null,
      workFormat: c.workFormat ?? null,
      schedule: c.schedule ?? null,
      experienceYearsMin: c.experienceYearsMin ?? null,
      requirements: c.requirements ?? [],
      responsibilities: c.responsibilities ?? [],
      benefits: c.benefits ?? [],
      // Matching compares canonical skill names; the employer's own wording stays in the posting.
      skills: unique((c.skills ?? []).map(canonicalSkill)).slice(0, 30),
      languagesRequired: unique((c.languagesRequired ?? []).map(canonicalSkill)),
      applyMethods,
      deadline: deadlineDate(c.deadline),
      postLanguage: detectLanguage(`${title}\n${description}`),
      redFlags: [],
    },
  };
}

export function criteriaOf(list: string[]): Pick<PostingContent, "mustHaves" | "niceToHaves" | "requirements"> {
  const { mustHaves, niceToHaves } = splitRequirements(list);
  return { mustHaves, niceToHaves, requirements: [...mustHaves, ...niceToHaves] };
}

/** Fills the form from a vacancy read out of a pasted post. Only facts the post stated; nothing is invented. */
export function contentFromExtracted(v: ExtractedVacancy, text: string, now = new Date()): PostingContent {
  const contacts = v.applyMethods
    .filter((m): m is { type: "phone" | "telegram"; value: string } => m.type === "phone" || m.type === "telegram")
    .map((m) => ({ type: m.type, value: m.type === "phone" ? normalizePhone(m.value) : normalizeTelegram(m.value) }))
    .filter((m): m is { type: "phone" | "telegram"; value: string } => !!m.value)
    .slice(0, 2);
  const deadline = v.deadline && v.deadline > now && v.deadline.getTime() <= now.getTime() + DEADLINE_MAX_DAYS * 86_400_000;
  const items = (list: string[], max: number) =>
    list
      .map((s) => s.trim().slice(0, 300))
      .filter(Boolean)
      .slice(0, max);
  return {
    title: v.title.trim().slice(0, 120),
    description: text.trim().slice(0, 8000),
    responsibilities: items(v.responsibilities, 20),
    // The pasted text is the description, so lines that do not fit a criterion are still there for candidates.
    ...criteriaOf(v.requirements),
    benefits: items(v.benefits, 20),
    skills: items(v.skills, 30).map((s) => s.slice(0, 60)),
    languagesRequired: items(v.languagesRequired, 6).map((s) => s.slice(0, 40)),
    salaryMin: v.salaryMin,
    salaryMax: v.salaryMin != null && v.salaryMax != null && v.salaryMax < v.salaryMin ? null : v.salaryMax,
    salaryCurrency: v.salaryCurrency,
    salaryPeriod: v.salaryPeriod,
    salaryGross: v.salaryGross,
    salaryNegotiable: v.salaryNegotiable,
    city: v.city,
    locationText: v.locationText?.slice(0, 200) ?? null,
    workFormat: v.workFormat,
    schedule: v.schedule,
    experienceYearsMin: v.experienceYearsMin != null && v.experienceYearsMin <= 50 ? v.experienceYearsMin : null,
    deadline: deadline ? new Date(v.deadline!.getTime() + 5 * 3_600_000).toISOString().slice(0, 10) : null,
    extraContacts: contacts,
  };
}
