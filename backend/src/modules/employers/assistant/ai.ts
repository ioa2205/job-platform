/**
 * The one way employer features call a model (HIRING_PLAN.md 6.2, H0).
 *
 * - Every call runs in the `employer` budget scope with the company's id and its daily cap from `limitsFor`, so it
 *   reserves the global employer allowance and the company's own, never a person's candidate allowance.
 * - `EMPLOYER_AI=off`, no configured provider, or a company cap of 0 make every helper answer "unavailable" without
 *   calling a provider; each feature then uses its fallback.
 * - Failures come back as codes. Nothing about a person (input or output) is logged here.
 */
import { AiError, aiProvider, generateObject } from "../../../ai/index.js";
import type { CallContext, GenerateObjectRequest } from "../../../ai/types.js";
import { config } from "../../../config.js";
import { logger } from "../../../logger.js";
import type { Company } from "../access.js";
import { limitsFor } from "../limits.js";

type CompanyForAi = Pick<Company, "id" | "verification" | "limits">;

export type EmployerAiFailure = "unavailable" | "budget_exceeded" | "failed";

export type EmployerAiOutcome<T> =
  | { ok: true; data: T; model: string }
  | {
      ok: false;
      reason: EmployerAiFailure;
      /** Worth trying again later (a job retries; a button says "try again"). */ retryable: boolean;
    };

/** Whether employer AI may run for this company right now. Opening a page never needs this to be true. */
export function employerAiAvailable(company: CompanyForAi): boolean {
  return config.EMPLOYER_AI === "on" && aiProvider() !== null && limitsFor(company).aiDailyUsd > 0;
}

/** The budget part of a call context: the employer scope, the company and its cap. */
export function employerScope(company: CompanyForAi): Pick<CallContext, "scope" | "companyId" | "companyDailyUsd"> {
  return { scope: "employer", companyId: company.id, companyDailyUsd: limitsFor(company).aiDailyUsd };
}

export type EmployerCall = {
  /** Task name, e.g. `employer_applicant_review` (HIRING_PLAN.md 5.1). */
  task: string;
  /** Prompt version, stored on the usage row. */
  version: string;
  /** The member who asked; null in background jobs. */
  userId: string | null;
  reason?: string;
};

/** Calls the model for a company, or reports why not. Never throws for AI reasons; programming errors still throw. */
export async function generateForCompany<T>(
  company: CompanyForAi,
  call: EmployerCall,
  request: GenerateObjectRequest<T>,
): Promise<EmployerAiOutcome<T>> {
  if (!employerAiAvailable(company)) return { ok: false, reason: "unavailable", retryable: false };
  try {
    const result = await generateObject(
      { task: call.task, version: call.version, userId: call.userId, reason: call.reason, ...employerScope(company) },
      request,
    );
    return { ok: true, data: result.data, model: result.model };
  } catch (err) {
    if (!(err instanceof AiError)) throw err;
    // The kind only: the message of an invalid-output error can quote the model's output about a person.
    logger.info({ task: call.task, companyId: company.id, kind: err.kind }, "Employer AI call did not complete");
    if (err.kind === "budget_exceeded") return { ok: false, reason: "budget_exceeded", retryable: true };
    if (err.kind === "not_configured") return { ok: false, reason: "unavailable", retryable: false };
    return { ok: false, reason: "failed", retryable: err.retryable };
  }
}
