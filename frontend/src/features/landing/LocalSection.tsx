import { useEffect, useState } from "react";
import { Icon, type IconName } from "@/components/Icon";
import { pageGutter } from "@/features/layout/TopBar";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/cn";
import { config } from "@/lib/config";
import { useInView, useReducedMotion } from "@/lib/motion";
import { Reveal, sectionTitle } from "./shared";

/** Greetings are shown in their own language whatever the page language is: that is the point. */
const greetings = [
  { text: "Assalomu alaykum!", lang: "uz-Latn", name: "O‘zbekcha" },
  { text: "Ассалому алайкум!", lang: "uz-Cyrl", name: "Ўзбекча" },
  { text: "Здравствуйте!", lang: "ru", name: "Русский" },
  { text: "Hello!", lang: "en", name: "English" },
] as const;

const ways: readonly { key: "telegram" | "recruiter" | "email" | "hh" | "forms" | "phone"; icon: IconName }[] = [
  { key: "telegram", icon: "telegram" },
  { key: "recruiter", icon: "message" },
  { key: "email", icon: "mail" },
  { key: "hh", icon: "briefcase" },
  { key: "forms", icon: "form" },
  { key: "phone", icon: "phone" },
];

/** One greeting after another lights up, as the assistant would open a message in each language. */
function Greetings() {
  const { t } = useI18n();
  const reduced = useReducedMotion();
  const [ref, seen] = useInView<HTMLDivElement>();
  const [active, setActive] = useState(0);
  const [held, setHeld] = useState(false);

  useEffect(() => {
    if (reduced || !seen || held) return;
    const timer = window.setInterval(() => setActive((index) => (index + 1) % greetings.length), 2400);
    return () => window.clearInterval(timer);
  }, [reduced, seen, held]);

  return (
    <div
      ref={ref}
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      className="rounded-card bg-lime p-5 text-ink sm:p-8 lg:p-10"
    >
      <p className="text-[0.8125rem] font-medium text-lime-ink">{t("landing.local.languages")}</p>
      <ul className="mt-6 flex flex-col gap-2 sm:mt-8">
        {greetings.map((greeting, index) => (
          <li
            key={greeting.lang}
            className={cn(
              "flex flex-wrap items-baseline justify-between gap-x-4 transition-[opacity,translate] duration-500 ease-settle",
              reduced || index === active ? "opacity-100" : "opacity-35",
              !reduced && index === active && "translate-x-1.5",
            )}
          >
            <span lang={greeting.lang} className="font-display text-[1.375rem] leading-tight font-medium tracking-[-0.03em] sm:text-[2rem]">
              {greeting.text}
            </span>
            <span lang={greeting.lang} className="shrink-0 text-[0.8125rem] text-lime-ink">
              {greeting.name}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function LocalSection() {
  const { t } = useI18n();
  return (
    <section aria-labelledby="local-title" className={cn("mx-auto max-w-[90rem] pt-24 lg:pt-40", pageGutter)}>
      <div className="grid grid-cols-[minmax(0,1fr)] items-center gap-10 lg:grid-cols-2 lg:gap-20">
        <Reveal>
          <h2 id="local-title" className={cn(sectionTitle, "max-w-xl")}>
            {t("landing.local.title")}
          </h2>
          <p className="mt-6 max-w-lg text-lg leading-relaxed text-ink-2">{t("landing.local.body", { app: config.appName })}</p>
        </Reveal>
        <Reveal delay={120}>
          <Greetings />
        </Reveal>
      </div>
      <h3 className="mt-20 text-[0.8125rem] font-medium text-ink-3 lg:mt-24">{t("landing.local.ways")}</h3>
      <ul className="mt-6 grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
        {ways.map((way, index) => (
          <li key={way.key}>
            <Reveal delay={(index % 3) * 90} className="flex gap-4">
              <span aria-hidden="true" className="flex size-11 shrink-0 items-center justify-center rounded-full bg-surface text-ink">
                <Icon name={way.icon} size={18} strokeWidth={1.6} />
              </span>
              <span>
                <span className="block font-semibold">{t(`landing.local.${way.key}Title`)}</span>
                <span className="mt-1 block text-[0.9375rem] leading-relaxed text-ink-2">
                  {way.key === "telegram"
                    ? t("landing.local.telegramBody")
                    : way.key === "email"
                      ? t("candidateRules.sendingConnection")
                      : t("candidate.handoff")}
                </span>
              </span>
            </Reveal>
          </li>
        ))}
      </ul>
      <div className="mt-8 rounded-card bg-surface p-6">
        <h3 className="font-semibold">{t("candidate.channelTitle")}</h3>
        <p className="mt-3 leading-relaxed text-ink-2">{t("candidate.channelHelp")}</p>
        <p className="mt-3 text-sm text-ink-3">{t("candidate.sentHelp")}</p>
      </div>
    </section>
  );
}
