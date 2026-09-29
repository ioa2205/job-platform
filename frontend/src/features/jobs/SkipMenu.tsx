import type { ReactNode } from "react";
import { Menu, MenuContent, MenuGap, MenuItem, MenuLabel, MenuTrigger } from "@/components/Menu";
import { useI18n } from "@/i18n";
import type { Decision } from "./queries";

export function SkipMenu({
  children,
  onSkip,
  busy = false,
}: {
  children: ReactNode;
  onSkip: (reason?: Decision["reason"]) => void;
  busy?: boolean;
}) {
  const { t } = useI18n();
  return (
    <Menu>
      <MenuTrigger asChild>{children}</MenuTrigger>
      <MenuContent>
        <MenuLabel>{t("jobs.skipTitle")}</MenuLabel>
        {(["role", "salary", "location", "company", "other"] as const).map((reason) => (
          <MenuItem key={reason} disabled={busy} onSelect={() => onSkip(reason)}>
            {t(`jobs.skipReasons.${reason === "other" ? "misc" : reason}`)}
          </MenuItem>
        ))}
        <MenuGap />
        <MenuItem disabled={busy} onSelect={() => onSkip()}>
          {t("jobs.skipWithout")}
        </MenuItem>
      </MenuContent>
    </Menu>
  );
}
