import { useI18n } from "@/i18n";
import { useId } from "react";
import "./cv-document.css";

export type CvTemplate = "ats" | "modern" | "classic";
const cvTemplates = ["ats", "modern", "classic"] as const;

export function CvDesignThumbnail({ template }: { template: CvTemplate }) {
  return (
    <span aria-hidden="true" className={`cv-mini cv-mini-${template}`}>
      <span className="cv-mini-name" />
      <span className="cv-mini-contact" />
      {[0, 1, 2].map((n) => (
        <span className="cv-mini-section" key={n}>
          <span />
          <i />
          <i />
          <i />
        </span>
      ))}
    </span>
  );
}

export function CvTemplatePicker({ value, onChange }: { value: CvTemplate; onChange: (value: CvTemplate) => void }) {
  const { t } = useI18n();
  const name = useId();
  return (
    <fieldset>
      <legend className="text-xl font-semibold">{t("cvExports.choose")}</legend>
      <p className="mt-2 text-sm leading-relaxed text-ink-3">{t("cvExports.hint")}</p>
      <div className="mt-5 grid gap-3 sm:grid-cols-3">
        {cvTemplates.map((template) => (
          <label
            key={template}
            className={`relative flex cursor-pointer gap-4 rounded-panel p-4 transition-colors sm:flex-col ${value === template ? "bg-lime-soft" : "bg-canvas hover:bg-lime-soft/50"}`}
          >
            <input
              type="radio"
              name={name}
              value={template}
              checked={value === template}
              onChange={() => onChange(template)}
              className="peer absolute inset-0 z-10 m-0 h-full w-full cursor-pointer opacity-0"
            />
            <span className="pointer-events-none absolute inset-0 rounded-panel peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ink" />
            <CvDesignThumbnail template={template} />
            <span className="min-w-0 flex-1">
              <span className="flex items-center justify-between gap-2 font-semibold">
                {t(`cvExports.${template}`)}
                <span
                  aria-hidden="true"
                  className={`flex size-5 shrink-0 items-center justify-center rounded-full ${value === template ? "bg-ink text-white" : "bg-ink/10"}`}
                >
                  {value === template ? "✓" : ""}
                </span>
              </span>
              <span className="mt-1.5 block text-sm leading-relaxed text-ink-2">{t(`cvExports.${template}Hint`)}</span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
