import { isApiError } from "@/api/errors";
import type { Translator } from "@/i18n";

/** The candidate-facing text for any error: the API's code translated, never the API's English message. */
export function errorMessage(i18n: Translator, error: unknown): string {
  if (isApiError(error) && error.code === "profile_changed") return i18n.t("cvExports.profile_changed");
  if (isApiError(error) && error.code === "cv_update_stale") return i18n.t("cvUpdate.stale");
  if (isApiError(error) && error.code === "cv_not_ready") return i18n.t("cvUpdate.notReady");
  if (isApiError(error) && error.code === "candidate_clarification_required") return i18n.t("candidate.check_conditions");
  if (isApiError(error) && error.code === "plan_action_stale") return i18n.t("states.retry");
  if (isApiError(error)) return i18n.tCode("employer.errors", error.code) ?? i18n.tCode("errors", error.code) ?? i18n.t("errors.unknown");
  return i18n.t("errors.unknown");
}
