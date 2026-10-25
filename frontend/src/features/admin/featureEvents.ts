import { api } from "@/api/client";
/** Optional product metrics carry only bounded categories, booleans and counts. Never search text. */
export function featureEvent(
  type: "shortlist_viewed" | "setup_started" | "plan_opened" | "comparison_opened",
  values: { hasEvidence?: boolean; count?: number } = {},
) {
  if (navigator.doNotTrack === "1" || (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl) return;
  void api.POST("/api/v1/analytics/feature", { body: { type, ...values } }).catch(() => undefined);
}
