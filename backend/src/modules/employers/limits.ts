/**
 * Every per-company limit in one place (HIRING_PLAN.md H0, decision D18).
 *
 * The defaults come from configuration; `companies.limits` holds an admin's overrides for one company. Paid plans
 * (later) will change only this file: a plan becomes another source of overrides.
 */
import { z } from "zod";
import { config } from "../../config.js";
import type { Company } from "./access.js";

export type CompanyLimits = {
  /** Postings live or waiting for review at the same time. */
  livePostings: number;
  /** The company's share of the employer AI budget per UTC day, in USD. 0 turns its AI features into their fallbacks. */
  aiDailyUsd: number;
  /** CVs the company may add from elsewhere per day (H6). */
  addedPerDay: number;
};

export const LIMIT_KEYS = ["livePostings", "aiDailyUsd", "addedPerDay"] as const satisfies readonly (keyof CompanyLimits)[];

/** Bounds for an admin's override. Wide enough for a large customer, narrow enough to catch a typo. */
export const LimitOverridesSchema = z
  .object({
    livePostings: z.number().int().min(0).max(1000),
    aiDailyUsd: z.number().min(0).max(100),
    addedPerDay: z.number().int().min(0).max(5000),
  })
  .partial()
  .strict();

export type LimitOverrides = z.infer<typeof LimitOverridesSchema>;

/** The configured defaults. Only the live-posting limit depends on the company (verified or not). */
export function defaultLimits(company: Pick<Company, "verification">): CompanyLimits {
  return {
    livePostings: company.verification === "verified" ? config.EMPLOYER_MAX_ACTIVE_VERIFIED : config.EMPLOYER_MAX_ACTIVE_UNVERIFIED,
    aiDailyUsd: config.AI_COMPANY_DAILY_USD,
    addedPerDay: config.EMPLOYER_ADDED_PER_DAY,
  };
}

/** The stored overrides, keeping only valid keys: a malformed value falls back to the default, never to "unlimited". */
export function overridesOf(company: Pick<Company, "limits">): LimitOverrides {
  const raw = company.limits && typeof company.limits === "object" ? (company.limits as Record<string, unknown>) : {};
  const out: LimitOverrides = {};
  for (const key of LIMIT_KEYS) {
    const parsed = LimitOverridesSchema.shape[key].safeParse(raw[key]);
    if (parsed.success && parsed.data !== undefined) out[key] = parsed.data;
  }
  return out;
}

/** The limits that apply to a company: an admin's override where there is one, otherwise the default. */
export function limitsFor(company: Pick<Company, "verification" | "limits">): CompanyLimits {
  return { ...defaultLimits(company), ...overridesOf(company) };
}

/**
 * Applies an admin's change to the stored overrides: a number sets an override, null removes it (back to the
 * default), a missing key leaves it as it is. Returns the new overrides and the keys that actually changed.
 */
export function mergeOverrides(
  current: LimitOverrides,
  change: { [K in keyof CompanyLimits]?: number | null },
): { overrides: LimitOverrides; changed: (keyof CompanyLimits)[] } {
  const overrides: LimitOverrides = { ...current };
  const changed: (keyof CompanyLimits)[] = [];
  for (const key of LIMIT_KEYS) {
    const value = change[key];
    if (value === undefined) continue;
    if (value === null) {
      if (key in overrides) {
        delete overrides[key];
        changed.push(key);
      }
    } else if (overrides[key] !== value) {
      overrides[key] = value;
      changed.push(key);
    }
  }
  return { overrides, changed };
}
