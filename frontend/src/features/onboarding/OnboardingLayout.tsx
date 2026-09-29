import { useBackButton } from "@/features/telegram/useBackButton";
import { Link, useRouterState } from "@tanstack/react-router";
import { useEffect, useRef, type ReactNode } from "react";
import type { SetupStep } from "@/app/router";
import { Wordmark } from "@/components/Wordmark";
import { LiveRegion, OfflineBanner } from "@/features/layout/Status";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/cn";
import { config } from "@/lib/config";

export const SETUP_STEPS = 5;

/** Five short bars: done in lime-green, the current one in forest, the rest waiting. */
function Progress({ step }: { step: SetupStep }) {
  const { t } = useI18n();
  const current = step === "done" ? SETUP_STEPS + 1 : step;
  return (
    <div className="flex items-center gap-4">
      <div
        role="progressbar"
        aria-label={t("onboarding.progressLabel")}
        aria-valuemin={1}
        aria-valuemax={SETUP_STEPS}
        aria-valuenow={Math.min(current, SETUP_STEPS)}
        aria-valuetext={step === "done" ? t("onboarding.done.eyebrow") : t("onboarding.progress", { step, total: SETUP_STEPS })}
        className="flex gap-1.5"
      >
        {Array.from({ length: SETUP_STEPS }, (_, index) => {
          const n = index + 1;
          return (
            <span
              key={n}
              className={cn(
                "h-1.5 rounded-full transition-[width,background-color] duration-500 ease-settle",
                n < current ? "w-7 bg-lime-deep sm:w-9" : n === current ? "w-9 bg-ink sm:w-11" : "w-7 bg-ink/10 sm:w-9",
              )}
            />
          );
        })}
      </div>
      {step !== "done" && (
        <span aria-hidden="true" className="hidden text-[0.9375rem] text-ink-3 tabular-nums sm:inline">
          {t("onboarding.progress", { step, total: SETUP_STEPS })}
        </span>
      )}
    </div>
  );
}

/**
 * The setup frame (D09 O01–O06): wordmark, progress and "Finish later" on top; each step fills the
 * page below and fades in, so the five steps feel like one conversation.
 */
export function OnboardingLayout({ step, children }: { step: SetupStep; children: ReactNode }) {
  const { t } = useI18n();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const main = useRef<HTMLElement>(null);
  const firstRender = useRef(true);
  useBackButton();

  // Each step is a new page for keyboard and screen-reader users: start them at its top.
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    main.current?.focus({ preventScroll: true });
    window.scrollTo({ top: 0 });
  }, [pathname]);

  return (
    <div className="flex min-h-dvh flex-col">
      <a
        href="#main"
        className="fixed top-3 left-3 z-50 -translate-y-24 rounded-full bg-ink px-5 py-3 font-semibold text-white transition-transform focus-visible:translate-y-0"
      >
        {t("a11y.skipToContent")}
      </a>
      <header
        className={cn(
          "onboarding-top-bar grid min-h-16 grid-cols-[auto_1fr_auto] items-center gap-4 px-4 sm:h-20 sm:px-10 lg:px-[4.5rem]",
          step === "done" && "lg:w-1/2",
        )}
      >
        <Link to="/today" aria-label={t("app.home", { app: config.appName })}>
          <Wordmark />
        </Link>
        <div className={cn("flex justify-center", step === "done" && "justify-end")}>
          <Progress step={step} />
        </div>
        {step === "done" ? (
          <span />
        ) : (
          <Link to="/today" className="flex min-h-11 items-center text-[0.9375rem] font-semibold text-ink-2 hover:text-ink">
            {t("onboarding.finishLater")}
          </Link>
        )}
      </header>
      <OfflineBanner />
      <main id="main" ref={main} tabIndex={-1} key={pathname} className="flex flex-1 animate-fade-in flex-col outline-none">
        {children}
      </main>
      <LiveRegion />
    </div>
  );
}

/** The column every step sits in. */
export function StepPage({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn("mx-auto flex w-full max-w-[62.5rem] flex-1 flex-col px-4 pt-6 sm:px-10 sm:pt-12 lg:pt-20", className)}>
      {children}
    </div>
  );
}

export function StepHeading({ eyebrow, title, lead }: { eyebrow: string; title: string; lead?: ReactNode }) {
  return (
    <div className="max-w-[52rem]">
      <p className="text-[0.9375rem] font-semibold text-ink-3">{eyebrow}</p>
      <h1 className="mt-3 font-display text-display-md font-medium sm:text-display-lg lg:text-[3.5rem] lg:leading-[1.08] lg:tracking-[-0.04em]">
        {title}
      </h1>
      {lead && <p className="mt-4 text-lg leading-relaxed text-ink-2">{lead}</p>}
    </div>
  );
}

/**
 * Back and the step's main action. On phones it stays at the bottom of the screen, so the action is
 * always within reach of the thumb.
 */
export function StepFooter({ back, children }: { back?: ReactNode; children?: ReactNode }) {
  return (
    <div className="sticky bottom-0 z-10 -mx-4 mt-auto flex items-center justify-between gap-4 bg-linear-to-t from-canvas from-70% to-transparent px-4 pt-8 pb-[max(1rem,var(--safe-bottom))] sm:static sm:mx-0 sm:bg-none sm:px-0 sm:pt-14 sm:pb-12">
      <div>{back}</div>
      {children}
    </div>
  );
}
