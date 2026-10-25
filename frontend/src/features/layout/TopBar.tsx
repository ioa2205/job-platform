import { Link } from "@tanstack/react-router";
import type { User } from "@/api/types";
import { Icon } from "@/components/Icon";
import { Wordmark } from "@/components/Wordmark";
import { AssistantStatus } from "@/features/assistant/AssistantStatus";
import { Bell } from "@/features/notifications/Bell";
import { useI18n } from "@/i18n";
import { config } from "@/lib/config";
import { AccountMenu } from "./AccountMenu";
import { LanguageMenu } from "./LanguageMenu";
import { navItems } from "./nav";

export const pageGutter = "px-4 sm:px-6 lg:px-10 xl:px-18";

/**
 * D09 top bar: wordmark and the five places on the left; the assistant's status with Pause,
 * the language and the avatar on the right. Below lg the places move to the tab bar and the
 * language moves into the avatar menu.
 */
export function TopBar({ user }: { user: User }) {
  const { t } = useI18n();
  return (
    <header className="app-top-bar relative z-20">
      <div className={`app-top-bar-content mx-auto flex h-16 max-w-[90rem] items-center justify-between gap-3 lg:h-22 ${pageGutter}`}>
        <div className="flex shrink-0 items-center gap-10 xl:gap-16">
          <Link to="/today" aria-label={t("app.home", { app: config.appName })} className="rounded-lg">
            <Wordmark className="text-[1.5rem] lg:text-[1.75rem]" />
          </Link>
          <nav aria-label={t("nav.main")} className="hidden lg:block">
            <ul className="flex items-center gap-7 text-base font-medium xl:gap-9">
              {navItems.map((item) => (
                <li key={item.to}>
                  <Link
                    to={item.to}
                    className="group relative inline-flex h-11 items-center text-ink-3 transition-colors hover:text-ink data-[status=active]:text-ink"
                  >
                    {t(item.label)}
                    <span
                      aria-hidden="true"
                      className="absolute bottom-0 left-1/2 hidden size-[5px] -translate-x-1/2 rounded-full bg-ink group-data-[status=active]:block"
                    />
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </div>
        <div className="flex min-w-0 items-center gap-2 lg:gap-5">
          <AssistantStatus />
          <Bell />
          <div className="hidden shrink-0 lg:block">
            <LanguageMenu />
          </div>
          <div className="hidden shrink-0 lg:block">
            <AccountMenu user={user} />
          </div>
          <div className="shrink-0 lg:hidden">
            <AccountMenu user={user} withLanguages />
          </div>
        </div>
      </div>
    </header>
  );
}

/**
 * The five places as a floating tab bar on phones and tablets ("Quiet tabs", Superdesign draft
 * eaa5168d, from D09). Inactive places are icons; the current one opens into an ink pill with its
 * label, so long Russian and Uzbek labels never truncate. Every tab keeps its name for screen readers.
 */
export function TabBar() {
  const { t } = useI18n();
  return (
    <nav
      aria-label={t("nav.main")}
      className="fixed inset-x-0 bottom-0 z-30 px-2 pb-[max(0.75rem,var(--safe-bottom))] min-[22.5rem]:px-3 lg:hidden"
    >
      <ul className="mx-auto flex h-16 max-w-md items-center gap-0.5 rounded-full bg-surface p-1.5 shadow-menu min-[22.5rem]:gap-1">
        {navItems.map((item) => (
          <li key={item.to} className="flex h-full min-w-10 flex-1 has-data-[status=active]:min-w-0 has-data-[status=active]:flex-initial">
            <Link
              to={item.to}
              aria-label={t(item.label)}
              className="group flex min-w-0 flex-1 items-center justify-center gap-1.5 rounded-full text-ink-3 transition-colors duration-200 hover:text-ink data-[status=active]:bg-ink data-[status=active]:px-3 data-[status=active]:text-white min-[22.5rem]:gap-2 min-[22.5rem]:data-[status=active]:px-4"
            >
              <Icon name={item.icon} size={20} className="shrink-0" />
              <span aria-hidden="true" className="hidden truncate text-[0.8125rem] font-semibold group-data-[status=active]:inline">
                {t(item.label)}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
