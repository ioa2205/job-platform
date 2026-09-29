import { createFileRoute } from "@tanstack/react-router";
import { Icon } from "@/components/Icon";
import { StepFooter, StepHeading, StepPage } from "@/features/onboarding/OnboardingLayout";
import { NextLink } from "@/features/onboarding/parts";
import { useChangeLocale } from "@/features/session/locale";
import { localeInfo, locales, useI18n } from "@/i18n";
import { cn } from "@/lib/cn";
import { useDocumentTitle } from "@/lib/useDocumentTitle";

export const Route = createFileRoute("/onboarding/language")({
  staticData: { setupStep: 1 },
  component: LanguageStep,
});

/** Step 1 (D09 O01): each language greets in itself; choosing one switches the page at once. */
function LanguageStep() {
  const { t, locale } = useI18n();
  const changeLocale = useChangeLocale();
  useDocumentTitle(t("onboarding.language.eyebrow"));

  return (
    <StepPage>
      <StepHeading eyebrow={t("onboarding.language.eyebrow")} title={t("onboarding.language.title")} lead={t("onboarding.language.lead")} />
      <fieldset className="mt-10 grid gap-3 sm:grid-cols-2 sm:gap-4">
        <legend className="sr-only">{t("onboarding.language.eyebrow")}</legend>
        {locales.map((option, index) => {
          const info = localeInfo[option];
          const chosen = option === locale;
          return (
            <label
              key={option}
              lang={info.tag}
              style={{ animationDelay: `${index * 70}ms` }}
              className={cn(
                "relative flex animate-rise cursor-pointer flex-col gap-1.5 rounded-card p-6 transition-colors duration-300 has-[:focus-visible]:shadow-[0_0_0_3px_var(--d09-lime)] sm:p-8",
                chosen ? "bg-ink text-white" : "bg-surface text-ink hover:bg-lime-soft",
              )}
            >
              <input
                type="radio"
                name="language"
                value={option}
                checked={chosen}
                onChange={() => changeLocale(option)}
                className="sr-only"
              />
              <span className="font-display text-[1.75rem] leading-none font-semibold tracking-[-0.03em] sm:text-[2rem]">
                {info.greeting}
              </span>
              <span className={cn("text-[0.9375rem]", chosen ? "text-on-night-2" : "text-ink-3")}>{info.endonym}</span>
              {chosen && (
                <span
                  aria-hidden="true"
                  className="absolute top-6 right-6 flex size-7 animate-pop items-center justify-center rounded-full bg-lime text-ink"
                >
                  <Icon name="check" size={14} strokeWidth={2.4} />
                </span>
              )}
            </label>
          );
        })}
      </fieldset>
      <StepFooter>
        <NextLink to="/onboarding/cv">{t("onboarding.continue")}</NextLink>
      </StepFooter>
    </StepPage>
  );
}
