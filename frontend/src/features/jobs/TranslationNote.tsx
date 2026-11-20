import { useI18n } from "@/i18n";
import { cn } from "@/lib/cn";
import type { VacancyTranslation } from "./translation";

/** "Machine translation from the original." and the "Show original" switch (HIRING_PLAN.md H10). */
export function TranslationNote({
  translation,
  original,
  onToggle,
  tone = "day",
  className,
}: {
  translation: VacancyTranslation | null;
  original: boolean;
  onToggle: () => void;
  tone?: "day" | "night";
  className?: string;
}) {
  const { t } = useI18n();
  if (!translation) return null;
  return (
    <p
      className={cn("flex flex-wrap items-center gap-x-3 gap-y-1 text-sm", tone === "night" ? "text-on-night-2" : "text-ink-3", className)}
    >
      {!original && <span>{t(translation.source === "edited" ? "reach.candidate.edited" : "reach.candidate.machine")}</span>}
      <button
        type="button"
        aria-pressed={original}
        onClick={onToggle}
        className={cn("min-h-11 cursor-pointer font-semibold underline underline-offset-4", tone === "night" ? "text-white" : "text-ink")}
      >
        {t(original ? "reach.candidate.showTranslation" : "reach.candidate.showOriginal")}
      </button>
    </p>
  );
}
