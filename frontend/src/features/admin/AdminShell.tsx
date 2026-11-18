import { useEffect, useRef, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import type { User } from "@/api/types";
import { Button } from "@/components/Button";
import { Icon, type IconName } from "@/components/Icon";
import { Wordmark } from "@/components/Wordmark";
import { AccountMenu } from "@/features/layout/AccountMenu";
import { LanguageMenu } from "@/features/layout/LanguageMenu";
import { OfflineBanner } from "@/features/layout/Status";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/cn";
import { ADMIN_DAYS, ADMIN_NAV_GROUPS, type AdminDays, type AdminTab } from "./search";

const TAB_ICONS: Record<AdminTab, IconName> = {
  overview: "today",
  moderation: "shield",
  employers: "briefcase",
  people: "profile",
  growth: "external",
  traffic: "search",
  marketplace: "jobs",
  costs: "document",
  ai: "form",
  operations: "refresh",
  system: "filters",
};

const PERIOD_TABS = new Set<AdminTab>(["overview", "costs", "ai", "growth", "traffic", "marketplace", "employers"]);

function tabHeading(tab: AdminTab, t: ReturnType<typeof useI18n>["t"]): { title: string; body: string } {
  switch (tab) {
    case "costs":
      return { title: t("admin.costsTitle"), body: t("admin.costsBody") };
    case "ai":
      return { title: t("admin.aiTitle"), body: t("admin.aiBody") };
    case "growth":
      return { title: t("admin.growthTitle"), body: t("admin.growthTabBody") };
    case "marketplace":
      return { title: t("admin.marketplaceTitle"), body: t("admin.marketplaceBody") };
    case "people":
      return { title: t("admin.peopleTitle"), body: t("admin.peopleBody") };
    case "employers":
      return { title: t("admin.employersTitle"), body: t("admin.employersBody") };
    case "moderation":
      return { title: t("admin.moderationTitle"), body: t("admin.moderationBody") };
    case "operations":
      return { title: t("admin.operationsTitle"), body: t("admin.operationsBody") };
    case "system":
      return { title: t("admin.systemTitle"), body: t("admin.systemBody") };
    case "traffic":
      return { title: t("admin.trafficTitle"), body: t("admin.trafficBody") };
    case "overview":
      return { title: t("admin.title"), body: t("admin.lead") };
  }
}

export function AdminShell({
  user,
  tab,
  days,
  isFetching,
  onTabChange,
  onDaysChange,
  onRefresh,
  children,
}: {
  user: User;
  tab: AdminTab;
  days: AdminDays;
  isFetching: boolean;
  onTabChange: (tab: AdminTab) => void;
  onDaysChange: (days: AdminDays) => void;
  onRefresh: () => void;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const main = useRef<HTMLElement>(null);
  const nav = useRef<HTMLElement>(null);
  const mounted = useRef(false);

  useEffect(() => {
    if (mounted.current) main.current?.focus({ preventScroll: true });
    mounted.current = true;
    // On a phone the tabs are one scrolling row: keep the open one in sight.
    nav.current?.querySelector<HTMLElement>('[aria-pressed="true"]')?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [tab]);

  const heading = tabHeading(tab, t);

  return (
    <div className="min-h-dvh">
      <a
        href="#main"
        className="fixed top-3 left-3 z-50 -translate-y-24 rounded-full bg-ink px-5 py-3 text-white focus-visible:translate-y-0"
      >
        {t("a11y.skipToContent")}
      </a>
      <header className="mx-auto flex max-w-[96rem] items-center justify-between gap-4 px-4 py-5 sm:px-8 lg:px-10">
        <div className="flex items-center gap-4">
          <Wordmark className="text-[1.75rem]" />
          <span className="rounded-full bg-lime-soft px-3 py-1 text-xs font-semibold text-lime-ink">{t("admin.admin")}</span>
        </div>
        <div className="flex items-center gap-2 sm:gap-4">
          <Link to="/today" className="hidden items-center gap-2 rounded-full px-3 py-2 text-sm font-medium text-ink-2 sm:flex">
            {t("admin.back")}
            <Icon name="arrowRight" />
          </Link>
          <LanguageMenu />
          <AccountMenu user={user} withLanguages />
        </div>
      </header>
      <OfflineBanner />
      <div className="mx-auto grid max-w-[96rem] gap-6 px-4 pb-12 sm:px-8 lg:grid-cols-[13.5rem_minmax(0,1fr)] lg:gap-8 lg:px-10">
        <aside className="min-w-0 lg:pt-6">
          <nav
            ref={nav}
            aria-label={t("admin.admin")}
            className="-mx-4 flex gap-1 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0 lg:sticky lg:top-6 lg:flex-col lg:gap-6"
          >
            {ADMIN_NAV_GROUPS.map((group) => (
              <div key={group.key} className="contents lg:flex lg:flex-col lg:gap-1">
                <p className="hidden px-4 pb-1 text-xs font-semibold tracking-[.12em] text-ink-3 uppercase lg:block">
                  {t(`admin.${group.key}`)}
                </p>
                {group.tabs.map((value) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={tab === value}
                    onClick={() => onTabChange(value)}
                    className={cn(
                      "flex shrink-0 cursor-pointer items-center gap-3 rounded-full px-4 py-2.5 text-sm font-medium whitespace-nowrap transition-colors",
                      tab === value ? "bg-ink text-white" : "text-ink-2 hover:bg-surface",
                    )}
                  >
                    <Icon name={TAB_ICONS[value]} size={18} />
                    {value === "growth" ? t("admin.growthNav") : t(`admin.${value}`)}
                  </button>
                ))}
              </div>
            ))}
            <Link to="/today" className="shrink-0 px-4 py-2.5 text-sm whitespace-nowrap text-ink-3 sm:hidden">
              {t("admin.back")}
            </Link>
          </nav>
        </aside>
        <main id="main" ref={main} tabIndex={-1} className="min-w-0 outline-none">
          <div className="mb-7 flex flex-wrap items-end justify-between gap-5 pt-4">
            <div>
              <p className="mb-3 text-xs font-semibold tracking-[.14em] text-ink-3 uppercase">{t("admin.live")}</p>
              <h1 className="font-display text-[clamp(1.5rem,3vw,2.25rem)] leading-tight font-medium tracking-tight">{heading.title}</h1>
              <p className="mt-3 max-w-2xl text-sm leading-relaxed text-ink-3">{heading.body}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {PERIOD_TABS.has(tab) && (
                <label>
                  <span className="sr-only">{t("admin.range")}</span>
                  <select
                    value={days}
                    onChange={(e) => onDaysChange(Number(e.target.value) as AdminDays)}
                    className="h-11 rounded-full bg-surface px-4 text-sm font-medium"
                  >
                    {ADMIN_DAYS.map((d) => (
                      <option key={d} value={d}>
                        {d === 1 ? t("admin.days1") : t("admin.days", { days: d })}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <Button variant="secondary" aria-label={t("admin.refresh")} disabled={isFetching} onClick={onRefresh}>
                <Icon name="refresh" />
                <span className="sr-only sm:not-sr-only">{t("admin.refresh")}</span>
              </Button>
            </div>
          </div>
          {children}
        </main>
      </div>
    </div>
  );
}
