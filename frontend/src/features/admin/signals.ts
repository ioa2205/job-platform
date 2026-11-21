/** Signals about companies (HIRING_PLAN.md H13): the sentence under each one. */
import type { useI18n } from "@/i18n";
import type { CompanySignal } from "./queries";

/** The line under a signal's name: its numbers, each with a label in words. */
export function signalDetail(signal: CompanySignal, t: ReturnType<typeof useI18n>["t"], pct: (v: number) => string): string {
  const d = signal.data;
  const title = signal.posting?.title ?? "";
  switch (signal.code) {
    case "harvesting":
      return t("admin.sigd_harvesting", { downloads: d.downloads ?? 0, exports: d.exports ?? 0, rate: pct(d.answerRate ?? 0) });
    case "ghosting":
      return t("admin.sigd_ghosting", { waiting: d.waiting ?? 0 });
    case "risky_edit":
      return t("admin.sigd_risky_edit", { title, edits: d.edits ?? 0 });
    case "exclusionary_published":
      return t("admin.sigd_exclusionary_published", { title, phrases: d.phrases ?? 0 });
    case "review_mistakes":
      return t("admin.sigd_review_mistakes", { reported: d.reported ?? 0, reviews: d.reviews ?? 0 });
  }
}
