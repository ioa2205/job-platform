import { Menu, MenuContent, MenuLabel, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "@/components/Menu";
import { Icon } from "@/components/Icon";
import { useChangeLocale } from "@/features/session/locale";
import { isLocale, localeInfo, locales, useI18n } from "@/i18n";
import { cn } from "@/lib/cn";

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

export function LanguageMenu({ tone = "day" }: { tone?: "day" | "night" }) {
  const { t, locale } = useI18n();
  return (
    <Menu>
      {/* The accessible name starts with the visible code so voice control ("click UZ") works. */}
      <MenuTrigger
        aria-label={`${localeInfo[locale].short}, ${t("language.current", { name: localeInfo[locale].endonym })}`}
        className={cn(
          "inline-flex h-11 min-w-18 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-full px-3 text-sm leading-none font-semibold whitespace-nowrap transition-colors",
          tone === "night" ? "text-on-night-2 hover:bg-night-raised hover:text-white" : "text-ink-2 hover:bg-surface hover:text-ink",
        )}
      >
        <span lang={localeInfo[locale].tag} className="whitespace-nowrap">
          {localeInfo[locale].short}
        </span>
        <Icon name="chevronRight" size={14} className="shrink-0 rotate-90" />
      </MenuTrigger>
      <MenuContent align="end">
        <LanguageChoices />
      </MenuContent>
    </Menu>
  );
}
