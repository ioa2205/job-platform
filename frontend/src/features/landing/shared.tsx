import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { buttonClass, type ButtonSize, type ButtonVariant } from "@/components/buttonStyles";
import { Icon } from "@/components/Icon";
import { Wordmark } from "@/components/Wordmark";
import { LanguageMenu } from "@/features/layout/LanguageMenu";
import { pageGutter } from "@/features/layout/TopBar";
import { useChangeLocale } from "@/features/session/locale";
import { localeInfo, locales, useI18n } from "@/i18n";
import { cn } from "@/lib/cn";
import { config } from "@/lib/config";
import { useInView } from "@/lib/motion";
import { useBotLink } from "./useBotLink";

/** Section headings on the landing page: Unbounded, large, balanced. */
export const sectionTitle =
  "font-display text-[2rem] leading-[1.08] font-medium tracking-[-0.04em] sm:text-[2.5rem] lg:text-[3.5rem] lg:leading-[1.04]";

/** "Start in Telegram": opens the bot, which creates the account and offers the Mini App. */
export function StartInTelegram({
  variant = "lime",
  size = "md",
  className,
  iconClassName,
}: {
  variant?: ButtonVariant;
  size?: ButtonSize;
  className?: string;
  iconClassName?: string;
}) {
  const { t } = useI18n();
  const bot = useBotLink();
  const content = (
    <>
      <Icon name="telegram" size={size === "xl" ? 18 : 16} strokeWidth={1.7} className={iconClassName} />
      {t("landing.start")}
    </>
  );
  const classes = cn(buttonClass({ variant, size }), className);
  return bot ? (
    <a href={bot} target="_blank" rel="noopener noreferrer" className={classes}>
      {content}
    </a>
  ) : (
    <Link to="/signup" className={classes}>
      {content}
    </Link>
  );
}

/**
 * "Job seekers / Employers" (LAUNCH_PLAN.md L4, F8): the two front pages as one switch on the night header. Shown
 * only while the employer side is on for this visitor.
 */
export function AudienceSwitch({ current, className }: { current: "seekers" | "employers"; className?: string }) {
  const { t } = useI18n();
  const item = (active: boolean) =>
    cn(
      "inline-flex min-h-9 flex-1 items-center justify-center rounded-full px-3 text-[0.8125rem] font-semibold whitespace-nowrap transition-colors sm:px-3.5 sm:text-sm lg:flex-initial",
      active ? "bg-white text-ink" : "text-on-night-2 hover:text-white",
    );
  return (
    <nav aria-label={t("employer.doors.switchLabel")} className={cn("flex shrink-0 rounded-full bg-white/10 p-1", className)}>
      <Link to="/" aria-current={current === "seekers" ? "page" : undefined} className={item(current === "seekers")}>
        {t("employer.doors.seekers")}
      </Link>
      <Link to="/employers" aria-current={current === "employers" ? "page" : undefined} className={item(current === "employers")}>
        {t("employer.doors.employers")}
      </Link>
    </nav>
  );
}

/** Shared dark top bar for `/` and `/employers`: wordmark + audience switch on the left, optional anchor nav in the center, language + log in + optional CTA on the right. */
export function PublicHeader({
  audience,
  showAudienceSwitch = true,
  links,
  loginTo,
  signedIn = false,
  cta,
}: {
  audience: "seekers" | "employers";
  showAudienceSwitch?: boolean;
  links?: readonly { href: string; label: string }[];
  loginTo: "/login" | "/employers/login";
  signedIn?: boolean;
  cta?: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <>
      <header className={cn("mx-auto flex h-16 max-w-[90rem] items-center justify-between gap-4 lg:h-22", pageGutter)}>
        <div className="flex shrink-0 items-center gap-5">
          <Link to="/" aria-label={t("app.home", { app: config.appName })} className="shrink-0 whitespace-nowrap text-white">
            <Wordmark className="text-[1.5rem] lg:text-[1.75rem]" />
          </Link>
          {showAudienceSwitch && <AudienceSwitch current={audience} className="hidden lg:inline-flex" />}
        </div>
        {links?.length ? (
          <nav aria-label={t("nav.main")} className="hidden xl:block">
            <ul className="flex items-center gap-5 text-sm font-medium">
              {links.map((link) => (
                <li key={link.href}>
                  <a href={link.href} className="whitespace-nowrap text-on-night-2 transition-colors hover:text-white">
                    {link.label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        ) : null}
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <LanguageMenu tone="night" />
          {!signedIn && (
            <Link
              to={loginTo}
              className="inline-flex min-h-11 shrink-0 items-center px-2.5 text-sm font-semibold whitespace-nowrap text-white/90 transition-colors hover:text-white"
            >
              {t("landing.nav.logIn")}
            </Link>
          )}
          {cta && <div className="hidden shrink-0 md:block">{cta}</div>}
        </div>
      </header>
      {showAudienceSwitch && (
        <div className={cn("mx-auto max-w-[90rem] pt-0.5 pb-1 lg:hidden", pageGutter)}>
          <AudienceSwitch current={audience} className="w-full max-w-[24rem]" />
        </div>
      )}
    </>
  );
}

/** A text link with a trailing arrow that nudges forward on hover. */
export function ArrowLink({
  to,
  children,
  className,
}: {
  to: "/signup" | "/login" | "/employers" | "/employers/signup";
  children: ReactNode;
  className?: string;
}) {
  return (
    <Link to={to} className={cn("group inline-flex min-h-11 items-center gap-2 font-semibold", className)}>
      {children}
      <Icon name="arrowRight" className="transition-transform duration-300 ease-settle group-hover:translate-x-1" />
    </Link>
  );
}

/** All four languages side by side, each named in its own script. */
export function LanguageSwitch({ tone = "day", className }: { tone?: "day" | "night"; className?: string }) {
  const { t, locale } = useI18n();
  const changeLocale = useChangeLocale();
  return (
    <div role="group" aria-label={t("language.label")} className={cn("flex items-center", className)}>
      {locales.map((option) => (
        <button
          key={option}
          type="button"
          lang={localeInfo[option].tag}
          aria-pressed={option === locale}
          aria-label={`${localeInfo[option].short}, ${localeInfo[option].endonym}`}
          onClick={() => changeLocale(option)}
          className={cn(
            "h-11 min-w-9 cursor-pointer rounded-full px-1.5 text-sm font-semibold transition-colors",
            tone === "night"
              ? "text-on-night-3 hover:text-white aria-pressed:text-white"
              : "text-ink-3 hover:text-ink aria-pressed:text-ink",
          )}
        >
          {localeInfo[option].short}
        </button>
      ))}
    </div>
  );
}

/** Fades and lifts its content in the first time it scrolls into view. */
export function Reveal({ children, delay = 0, className }: { children: ReactNode; delay?: number; className?: string }) {
  const [ref, shown] = useInView<HTMLDivElement>({ threshold: 0.15 });
  return (
    <div
      ref={ref}
      data-shown={shown}
      style={shown && delay ? { transitionDelay: `${delay}ms` } : undefined}
      className={cn(
        "transition-[opacity,translate] duration-900 ease-settle data-[shown=false]:translate-y-6 data-[shown=false]:opacity-0",
        className,
      )}
    >
      {children}
    </div>
  );
}

/** A lime tick in a circle: something the assistant checked or confirmed. */
export function LimeCheck({ size = "md", className }: { size?: "sm" | "md" | "lg"; className?: string }) {
  const box = { sm: "size-4", md: "size-[1.125rem]", lg: "size-6" }[size];
  return (
    <span
      aria-hidden="true"
      className={cn("inline-flex shrink-0 items-center justify-center rounded-full bg-lime text-ink", box, className)}
    >
      <Icon name="check" size={size === "lg" ? 13 : 10} strokeWidth={2.2} />
    </span>
  );
}
