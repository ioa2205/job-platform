import { Avatar } from "@/features/session/Avatar";
import { Link, useNavigate } from "@tanstack/react-router";
import type { User } from "@/api/types";
import { Icon } from "@/components/Icon";
import { Menu, MenuContent, MenuGap, MenuItem, MenuTrigger } from "@/components/Menu";
import { useSignOut } from "@/features/session/queries";
import { config, supportLink } from "@/lib/config";
import { displayNameOf } from "@/features/session/user";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/cn";
import { LanguageChoices } from "./LanguageMenu";

/**
 * The avatar and its menu. On phones the language choices live here too, since the top bar
 * has no room for a separate language button.
 */
export function AccountMenu({ user, withLanguages, className }: { user: User; withLanguages?: boolean; className?: string }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const signOut = useSignOut();
  const name = displayNameOf(user);

  return (
    <Menu>
      <MenuTrigger
        aria-label={t("account.menu", { name: name ?? t("account.fallbackName") })}
        className={cn(
          "inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full bg-apricot-soft font-display text-[0.9375rem] font-medium text-apricot-ink transition-transform active:scale-95",
          className,
        )}
      >
        <Avatar user={user} className="size-11 text-[0.9375rem]" />
      </MenuTrigger>
      <MenuContent align="end" className="w-72">
        <div className="px-3 pt-2 pb-3">
          <p className="text-[0.8125rem] text-ink-3">{t("account.signedInAs")}</p>
          <p className="truncate font-semibold">{name ?? t("account.fallbackName")}</p>
        </div>
        <MenuItem asChild>
          <Link to="/profile">
            <Icon name="profile" className="text-ink-3" />
            {t("account.profile")}
          </Link>
        </MenuItem>
        {user.role === "admin" && (
          <MenuItem asChild>
            <Link to="/admin" search={{ tab: "overview", days: 30 }}>
              <Icon name="shield" className="text-ink-3" />
              {t("admin.admin")}
            </Link>
          </MenuItem>
        )}
        <MenuItem asChild>
          <Link to="/settings/assistant">
            <Icon name="form" className="text-ink-3" />
            {t("settings.assistant.title")}
          </Link>
        </MenuItem>
        <MenuItem asChild>
          <Link to="/settings/account">
            <Icon name="profile" className="text-ink-3" />
            {t("settings.account.title")}
          </Link>
        </MenuItem>
        {withLanguages ? (
          <>
            <MenuGap />
            <LanguageChoices />
          </>
        ) : null}
        <MenuGap />
        <MenuItem asChild>
          <a href={supportLink} target="_blank" rel="noopener noreferrer">
            <Icon name="message" className="text-ink-3" />
            {config.supportTelegram ? t("settings.account.help") : t("candidateRules.contactPending")}
          </a>
        </MenuItem>
        <MenuGap />
        <MenuItem disabled={signOut.isPending} onSelect={() => signOut.mutate(undefined, { onSettled: () => void navigate({ to: "/" }) })}>
          <Icon name="signOut" className="text-ink-3" />
          {t("account.signOut")}
        </MenuItem>
      </MenuContent>
    </Menu>
  );
}
