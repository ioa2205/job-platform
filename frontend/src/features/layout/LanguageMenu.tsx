import { Menu, MenuContent, MenuLabel, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "@/components/Menu";
import { useChangeLocale } from "@/features/session/locale";
import { isLocale, localeInfo, locales, useI18n } from "@/i18n";

/** Language choices as a radio group, each written in its own language. Reused inside the account menu on phones. */
export function LanguageChoices() {
  const { t, locale } = useI18n();
  const changeLocale = useChangeLocale();
  return (
    <>
      <MenuLabel>{t("language.label")}</MenuLabel>
      <MenuRadioGroup value={locale} onValueChange={(value) => isLocale(value) && changeLocale(value)}>
        {locales.map((option) => (
          <MenuRadioItem key={option} value={option} lang={localeInfo[option].tag}>
            {localeInfo[option].endonym}
          </MenuRadioItem>
        ))}
      </MenuRadioGroup>
    </>
  );
}

export function LanguageMenu() {
  const { t, locale } = useI18n();
  return (
    <Menu>
      {/* The accessible name starts with the visible code so voice control ("click UZ") works. */}
      <MenuTrigger
        aria-label={`${localeInfo[locale].short}, ${t("language.current", { name: localeInfo[locale].endonym })}`}
        className="h-11 cursor-pointer rounded-full px-2 text-sm font-semibold text-ink-2 transition-colors hover:text-ink"
      >
        {localeInfo[locale].short}
      </MenuTrigger>
      <MenuContent align="end">
        <LanguageChoices />
      </MenuContent>
    </Menu>
  );
}
