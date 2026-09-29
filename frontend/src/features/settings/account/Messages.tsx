import { useState } from "react";
import type { Preferences, User } from "@/api/types";
import { Menu, MenuContent, MenuTrigger } from "@/components/Menu";
import { LanguageChoices } from "@/features/layout/LanguageMenu";
import { MorningTimeField } from "@/features/onboarding/MorningTime";
import { useSavePreferences } from "@/features/onboarding/queries";
import { localeInfo, useI18n } from "@/i18n";
import { announce } from "@/lib/announce";
import { errorMessage } from "@/lib/errorMessage";
import { Row, Section, quietAction } from "./shared";

export function Messages({ user, preferences }: { user: User; preferences: Preferences }) {
  const i18n = useI18n();
  const { t, locale } = i18n;
  const save = useSavePreferences();
  const [editingTime, setEditingTime] = useState(false);
  const change = (next: Preferences) => save.mutate(next, { onSuccess: () => announce(t("settings.assistant.saved")) });
  return (
    <Section title={t("settings.account.messages")}>
      <Row
        title={t("settings.account.language", { name: localeInfo[locale].endonym })}
        detail={t("settings.account.languageHelp")}
        action={
          <Menu>
            <MenuTrigger className={quietAction}>{t("settings.account.change")}</MenuTrigger>
            <MenuContent align="end">
              <LanguageChoices />
            </MenuContent>
          </Menu>
        }
      />
      <Row
        title={
          preferences.digestHour === null
            ? t("settings.account.morningOff")
            : t("settings.account.morning", { time: `${String(preferences.digestHour).padStart(2, "0")}:00` })
        }
        detail={user.telegram.linked ? t("settings.account.morningTelegram") : t("settings.account.morningConnect")}
        action={
          editingTime ? (
            <MorningTimeField
              allowOff
              value={preferences.digestHour}
              onChange={(digestHour) => {
                change({ ...preferences, digestHour });
                setEditingTime(false);
              }}
            />
          ) : (
            <button type="button" className={quietAction} onClick={() => setEditingTime(true)}>
              {t("settings.account.change")}
            </button>
          )
        }
      />
      <Row
        title={t("settings.account.instant")}
        detail={t("settings.account.instantHelp")}
        action={
          <button
            type="button"
            role="switch"
            aria-label={t("settings.account.instant")}
            aria-checked={preferences.instantAlerts}
            disabled={save.isPending}
            onClick={() => change({ ...preferences, instantAlerts: !preferences.instantAlerts })}
            className={`relative h-11 w-20 cursor-pointer rounded-full ${preferences.instantAlerts ? "bg-lime" : "bg-canvas"}`}
          >
            <span className={`absolute top-1.5 size-8 rounded-full bg-ink ${preferences.instantAlerts ? "left-10" : "left-1.5"}`} />
          </button>
        }
      />
      {save.error && (
        <p role="alert" className="text-sm text-danger">
          {errorMessage(i18n, save.error)}
        </p>
      )}
    </Section>
  );
}
