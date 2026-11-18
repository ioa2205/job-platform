import { Link, useRouterState } from "@tanstack/react-router";
import type { ReactNode } from "react";
import type { AuthAudience, AuthFoot, AuthPanel } from "@/app/router";
import { DotField } from "@/components/DotField";
import { Wordmark } from "@/components/Wordmark";
import { VACANCIES_READ } from "@/features/landing/sample";
import { LanguageMenu } from "@/features/layout/LanguageMenu";
import { rich, useI18n } from "@/i18n";
import { config, supportLink } from "@/lib/config";
import { useCountUp } from "@/lib/motion";

/** The dark half of the sign-in screens: the night of vacancies, with a line about what's waiting. */
function NightPanel({ panel, audience }: { panel: AuthPanel; audience: AuthAudience }) {
  const { t } = useI18n();
  const employer = audience === "employer";
  const count = useCountUp(VACANCIES_READ, { start: panel === "signup" && !employer });
  const caption = {
    signup: employer ? t("employer.doors.auth.panelSignupCaption") : t("auth.panel.signupCaption", { count }),
    login: employer ? t("employer.doors.auth.panelLoginCaption") : t("auth.panel.loginCaption"),
    help: t("auth.panel.helpCaption"),
  }[panel];
  const line = {
    signup: employer ? t("employer.doors.auth.panelSignupLine") : t("auth.panel.signupLine"),
    login: employer ? t("employer.doors.auth.panelLoginLine") : t("auth.panel.loginLine"),
    help: t("auth.panel.helpLine"),
  }[panel];

  return (
    <aside
      aria-hidden="true"
      className="on-night sticky top-4 hidden h-[calc(100dvh-2rem)] w-[48%] max-w-[42rem] shrink-0 flex-col rounded-horizon bg-night p-14 text-white lg:flex xl:p-20"
    >
      <DotField className="w-full flex-1" />
      <p key={`${panel}-${audience}-caption`} className="mt-10 animate-fade-in text-[0.9375rem] text-apricot tabular-nums">
        {caption}
      </p>
      <p
        key={`${panel}-${audience}`}
        className="mt-3 animate-rise font-display text-[2.5rem] leading-[1.05] font-medium tracking-[-0.04em] xl:text-[3.25rem]"
      >
        {line}
      </p>
    </aside>
  );
}

function Footnote({ foot }: { foot: AuthFoot }) {
  const { t } = useI18n();
  const underline = "font-medium text-ink-2 underline underline-offset-4 hover:text-ink";
  if (foot === "consent") {
    return rich(t("auth.signup.consent"), {
      terms: (chunk) => (
        <Link to="/terms" className={underline}>
          {chunk}
        </Link>
      ),
      privacy: (chunk) => (
        <Link to="/privacy" className={underline}>
          {chunk}
        </Link>
      ),
    });
  }
  if (foot === "never") return t("auth.help.never");
  if (!config.supportTelegram)
    return (
      <Link to="/privacy" className="font-semibold underline">
        {t("candidateRules.contactPending")}
      </Link>
    );
  return rich(t("auth.needHelp", { handle: config.supportTelegram }), {
    link: (chunk) => (
      <a href={supportLink} target="_blank" rel="noopener noreferrer" className="font-semibold text-ink hover:underline">
        {chunk}
      </a>
    ),
  });
}

/**
 * Sign-up and sign-in frame (D09 A01–A05): the form on the canvas, the night panel beside it on large
 * screens. The content fades in on each step so moving between steps feels like one flow.
 */
export function AuthLayout({
  panel,
  foot,
  audience = "candidate",
  children,
}: {
  panel: AuthPanel;
  foot: AuthFoot;
  audience?: AuthAudience;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  return (
    <div className="flex min-h-dvh gap-4 lg:p-4">
      <div className="auth-page-content flex min-h-dvh flex-1 flex-col px-4 pt-4 pb-8 sm:px-10 lg:min-h-0 lg:px-14 lg:pt-6 xl:px-24">
        <div className="flex h-12 items-center justify-between">
          <Link to="/" aria-label={t("app.home", { app: config.appName })}>
            <Wordmark className="text-[1.625rem]" />
          </Link>
          <LanguageMenu />
        </div>
        <main id="main" tabIndex={-1} className="flex w-full max-w-[28rem] flex-1 flex-col justify-center py-12 outline-none">
          <div key={pathname} className="animate-fade-in">
            {children}
          </div>
        </main>
        <p className="max-w-[28rem] text-sm leading-relaxed text-ink-3">
          <Footnote foot={foot} />
        </p>
      </div>
      <NightPanel panel={panel} audience={audience} />
    </div>
  );
}
