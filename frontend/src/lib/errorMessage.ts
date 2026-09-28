import { isApiError } from "@/api/errors";
import type { Translator } from "@/i18n";

/** The candidate-facing text for any error: the API's code translated, never the API's English message. */
export function errorMessage(i18n: Translator, error: unknown): string {
  if (isApiError(error)) return i18n.tCode("errors", error.code) ?? i18n.t("errors.unknown");
  return i18n.t("errors.unknown");
}
