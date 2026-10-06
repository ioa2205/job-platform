import { useId } from "react";
import { useI18n } from "@/i18n";
import { requiredCvLanguage, type LanguageChoice } from "@/lib/material-language";

export function CvLanguageControl({
  value,
  onChange,
  disabled,
  description = "",
}: {
  value: LanguageChoice;
  onChange: (value: LanguageChoice) => void;
  disabled?: boolean;
  description?: string;
}) {
  const id = useId();
  const { t } = useI18n();
  const required = requiredCvLanguage(description);
  const names = { en: "English", ru: "Русский", uz: "O‘zbekcha (Lotin)", uz_cyrl: "Ўзбекча (Кирилл)" };
  return (
    <div className="mb-4 space-y-2">
      <label htmlFor={id} className="block text-sm font-semibold">
        {t("cv.generationLanguage")}
      </label>
      <select
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value as LanguageChoice)}
        disabled={disabled}
        aria-describedby={`${id}-hint`}
        className="min-h-11 w-full rounded-panel border border-ink/20 bg-surface px-3 py-2 text-sm text-ink"
      >
        <option value="auto">{t("cv.languageAuto")}</option>
        {Object.entries(names).map(([key, name]) => (
          <option key={key} value={key}>
            {name}
          </option>
        ))}
      </select>
      <p id={`${id}-hint`} className="text-sm leading-relaxed opacity-75">
        {required ? t("cv.languageRequired", { language: names[required] }) : t("cv.languageHint")}
      </p>
    </div>
  );
}
