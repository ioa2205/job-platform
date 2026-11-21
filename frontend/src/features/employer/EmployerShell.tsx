import { useQuery } from "@tanstack/react-query";
import { Link, useRouterState } from "@tanstack/react-router";
import { useEffect, useRef, type ReactNode } from "react";
import type { User } from "@/api/types";
import { Icon } from "@/components/Icon";
import { Menu, MenuContent, MenuGap, MenuItem, MenuLabel, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "@/components/Menu";
import { Wordmark } from "@/components/Wordmark";
import { AccountMenu } from "@/features/layout/AccountMenu";
import { Bell } from "@/features/notifications/Bell";
import { LanguageMenu } from "@/features/layout/LanguageMenu";
import { LiveRegion, OfflineBanner } from "@/features/layout/Status";
import { pageGutter } from "@/features/layout/TopBar";
import { useLocaleSync } from "@/features/session/locale";
import { useBackButton } from "@/features/telegram/useBackButton";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/cn";
import { config } from "@/lib/config";
import { navItemsFor } from "./nav";
import { companyQueryOptions } from "./queries";
import { chooseCompany } from "./selection";
import type { CompanySummary } from "./types";

type PillState = "verified" | "pending" | "unverified" | "rejected" | "suspended";

function pillState(company: CompanySummary): PillState {
  return company.suspended ? "suspended" : company.verification;
}

const pillTone: Record<PillState, string> = {
  verified: "bg-lime-soft text-lime-ink",
  pending: "bg-apricot-soft text-apricot-ink",
  unverified: "bg-canvas text-ink-2",
  rejected: "bg-canvas text-ink-2",
  suspended: "bg-danger-soft text-danger",
};

const dotTone: Record<PillState, string> = {
  verified: "bg-lime",
  pending: "bg-apricot",
  unverified: "bg-ink-4",
  rejected: "bg-ink-4",
  suspended: "bg-danger",
};

/** Company name plus its state, where the candidate bar shows the assistant's status (plan section 6). */
function PillBody({ company, chevron }: { company: CompanySummary; chevron?: boolean }) {
  const { t } = useI18n();
  const state = pillState(company);
  return (
    <>
      <span aria-hidden="true" className={cn("size-2 shrink-0 rounded-full", dotTone[state])} />
      <span className="min-w-0 truncate font-semibold">{company.name}</span>
      <span className="hidden shrink-0 sm:inline">· {t(`employer.pill.${state}`)}</span>
      {chevron && <Icon name="chevronRight" size={14} className="shrink-0 rotate-90" />}
    </>
  );
}

const pillClass = "inline-flex h-11 max-w-[min(15rem,42vw)] min-w-0 items-center gap-2 rounded-full px-4 text-[0.875rem] sm:max-w-xs";

export function CompanyPill({ company }: { company: CompanySummary }) {
  const { t } = useI18n();
  const state = pillState(company);
  return (
    <Link
      to="/employer/company"
      aria-label={t("employer.pill.label", { company: company.name, state: t(`employer.pill.${state}`) })}
      className={cn(pillClass, pillTone[state])}
    >
      <PillBody company={company} />
    </Link>
  );
}

/** Shown only when the person belongs to more than one company; the choice is remembered on this device. */
export function CompanySwitcher({ companies, selected }: { companies: readonly CompanySummary[]; selected: CompanySummary }) {
  const { t } = useI18n();
  const state = pillState(selected);
  return (
    <Menu>
      <MenuTrigger
        aria-label={t("employer.switcher.label", { company: selected.name })}
        className={cn(pillClass, pillTone[state], "cursor-pointer")}
      >
        <PillBody company={selected} chevron />
      </MenuTrigger>
      <MenuContent align="start" className="w-72">
        <MenuLabel>{t("employer.switcher.title")}</MenuLabel>
        <MenuRadioGroup value={selected.id} onValueChange={(id) => chooseCompany(id)}>
          {companies.map((company) => (
            <MenuRadioItem key={company.id} value={company.id}>
              <span className="min-w-0 flex-1 truncate">{company.name}</span>
              <span className="shrink-0 text-[0.8125rem] text-ink-3">{t(`employer.roles.${company.role}`)}</span>
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
        {companies.length < 3 && (
          <>
            <MenuGap />
            <MenuItem asChild>
              <Link to="/employer/start" search={{ add: true }}>
                <Icon name="plus" className="text-ink-3" />
                {t("employer.switcher.add")}
              </Link>
            </MenuItem>
          </>
        )}
      </MenuContent>
    </Menu>
  );
}

function EmployerTopBar({
  user,
  companies,
  selected,
}: {
  user: User;
  companies: readonly CompanySummary[];
  selected: CompanySummary | null;
}) {
  const { t } = useI18n();
  return (
    <header className="app-top-bar relative z-20">
      <div className={`app-top-bar-content mx-auto flex h-16 max-w-[90rem] items-center justify-between gap-3 lg:h-22 ${pageGutter}`}>
        <div className="flex min-w-0 items-center gap-10 xl:gap-16">
          <Link to="/employer" aria-label={t("employer.home", { app: config.appName })} className="shrink-0 rounded-lg">
            <Wordmark className="text-[1.5rem] lg:text-[1.75rem]" />
          </Link>
          {selected && (
            <nav aria-label={t("employer.nav.main")} className="hidden lg:block">
              <ul className="flex items-center gap-7 text-base font-medium xl:gap-9">
                {navItemsFor(selected.role).map((item) => (
                  <li key={item.to}>
                    <Link
                      to={item.to}
                      activeOptions={{ exact: item.to === "/employer" }}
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
          )}
        </div>
        <div className="flex min-w-0 items-center gap-2 lg:gap-5">
          {selected &&
            (companies.length > 1 ? <CompanySwitcher companies={companies} selected={selected} /> : <CompanyPill company={selected} />)}
          {selected && !selected.suspended && selected.verification === "unverified" && (
            <Link
              to="/employer/company"
              hash="verification"
              className="hidden min-h-11 shrink-0 items-center px-1 text-[0.875rem] font-semibold text-ink underline underline-offset-4 xl:inline-flex"
            >
              {t("employer.pill.verify")}
            </Link>
          )}
          {selected && <Bell audience="employer" />}
          <div className="hidden shrink-0 lg:block">
            <LanguageMenu />
          </div>
          <div className="hidden shrink-0 lg:block">
            <AccountMenu user={user} workspace="employer" />
          </div>
          <div className="shrink-0 lg:hidden">
            <AccountMenu user={user} workspace="employer" withLanguages />
          </div>
        </div>
      </div>
    </header>
  );
}

/** The hiring places as the same floating tab bar the candidate side uses on phones. */
function EmployerTabBar({ role }: { role: CompanySummary["role"] }) {
  const { t } = useI18n();
  return (
    <nav
      aria-label={t("employer.nav.main")}
      className="fixed inset-x-0 bottom-0 z-30 px-2 pb-[max(0.75rem,var(--safe-bottom))] min-[22.5rem]:px-3 lg:hidden"
    >
      <ul className="mx-auto flex h-16 max-w-sm items-center gap-1 rounded-full bg-surface p-1.5 shadow-menu">
        {navItemsFor(role).map((item) => (
          <li key={item.to} className="flex h-full min-w-10 flex-1 has-data-[status=active]:min-w-0 has-data-[status=active]:flex-initial">
            <Link
              to={item.to}
              activeOptions={{ exact: item.to === "/employer" }}
              aria-label={t(item.label)}
              className="group flex min-w-0 flex-1 items-center justify-center gap-2 rounded-full text-ink-3 transition-colors duration-200 hover:text-ink data-[status=active]:bg-ink data-[status=active]:px-4 data-[status=active]:text-white"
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

/** Shown on every page of a suspended company, with the reason when the company details have loaded. */
function SuspendedBanner({ companyId }: { companyId: string }) {
  const { t, tCode } = useI18n();
  const company = useQuery(companyQueryOptions(companyId));
  const code = company.data?.suspendedReason;
  const reason = code ? (tCode("employer.suspension", code) ?? t("employer.overview.suspendedOther")) : null;
  return (
    <div role="status" className="mb-6 space-y-1 rounded-panel bg-danger-soft px-5 py-4 text-[0.9375rem] leading-relaxed text-danger">
      <p className="font-semibold">{t("employer.overview.suspended")}</p>
      {reason && <p>{t("employer.overview.suspendedReason", { reason })}</p>}
    </div>
  );
}

/**
 * The hiring workspace frame, built like the candidate AppShell from the same pieces: skip link, top bar,
 * offline banner, the page, the phone tab bar and the live region. There is no candidate setup banner here.
 */
export function EmployerShell({
  user,
  companies,
  selected,
  children,
}: {
  user: User;
  companies: readonly CompanySummary[];
  selected: CompanySummary | null;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const main = useRef<HTMLElement>(null);
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const firstRender = useRef(true);
  useBackButton();
  useLocaleSync(user);

  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    main.current?.focus({ preventScroll: true });
  }, [pathname]);

  return (
    <div className="flex min-h-dvh flex-col">
      <a
        href="#main"
        className="fixed top-3 left-3 z-50 -translate-y-24 rounded-full bg-ink px-5 py-3 font-semibold text-white transition-transform focus-visible:translate-y-0"
      >
        {t("a11y.skipToContent")}
      </a>
      <EmployerTopBar user={user} companies={companies} selected={selected} />
      <OfflineBanner />
      <main
        id="main"
        ref={main}
        tabIndex={-1}
        className={cn(
          "mx-auto w-full max-w-[90rem] min-w-0 flex-1 pt-4 outline-none lg:pt-8 lg:pb-16",
          selected ? "pb-[calc(8rem+var(--safe-bottom))]" : "pb-16",
          pageGutter,
        )}
      >
        {selected?.suspended && <SuspendedBanner companyId={selected.id} />}
        {children}
      </main>
      {selected && <EmployerTabBar role={selected.role} />}
      <LiveRegion />
    </div>
  );
}
