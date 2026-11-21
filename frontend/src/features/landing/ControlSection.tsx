import { useState } from "react";
import { Icon } from "@/components/Icon";
import { pageGutter } from "@/features/layout/TopBar";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/cn";
import { config } from "@/lib/config";
import { LimeCheck, Reveal, sectionTitle } from "./shared";

const levels = ["suggest", "prepare", "approve", "autopilot"] as const;
type Level = (typeof levels)[number];

const promises = ["invents", "asks", "proof", "accounts"] as const;

/**
 * "You decide how much it does": the four assistant levels as a track the visitor can try.
 * The lime thumb slides to the chosen level; nothing is saved (this is the public page).
 */
function LevelTrack() {
  const { t } = useI18n();
  const [chosen, setChosen] = useState<Level>("approve");
  const index = levels.indexOf(chosen);

  return (
    <div role="group" aria-label={t("landing.control.levels")} className="relative mt-12 lg:mt-14">
      {/* The track behind the four choices (large screens). */}
      <div aria-hidden="true" className="absolute inset-x-0 top-0 hidden h-14 rounded-full bg-night-raised lg:block">
        <span
          className="absolute inset-y-1 left-1 w-[calc(25%-0.5rem)] rounded-full bg-lime transition-transform duration-500 ease-settle"
          style={{ transform: `translateX(calc(${index * 100}% + ${index * 0.5}rem))` }}
        />
      </div>
      <div className="relative grid gap-2 lg:grid-cols-4 lg:gap-0">
        {levels.map((level) => {
          const selected = level === chosen;
          return (
            <button
              key={level}
              type="button"
              aria-pressed={selected}
              onClick={() => setChosen(level)}
              className={cn(
                "group flex cursor-pointer flex-col rounded-panel px-5 py-4 text-left transition-colors duration-300 lg:rounded-none lg:bg-transparent lg:px-4 lg:py-0 lg:text-center",
                selected ? "bg-lime text-ink lg:text-white" : "bg-night-raised text-white hover:bg-white/12 lg:hover:bg-transparent",
              )}
            >
              <span aria-hidden="true" className="hidden h-14 items-center justify-center lg:flex">
                {selected ? (
                  <span className="px-2 text-center text-sm leading-tight font-semibold text-ink">{t(`landing.control.${level}`)}</span>
                ) : level === "autopilot" ? (
                  <Icon name="lock" className="text-on-night-3" />
                ) : (
                  <span className="size-1.5 rounded-full bg-lime/80 transition-transform group-hover:scale-150" />
                )}
              </span>
              <span className="font-semibold lg:mt-5">
                {t(`landing.control.${level}`)}
                {level === "approve" && (
                  <span className={cn("ml-1.5 text-[0.8125rem] font-medium", selected ? "text-lime-ink lg:text-lime" : "text-lime")}>
                    · {t("landing.control.default")}
                  </span>
                )}
              </span>
              <span
                className={cn(
                  "mt-1 text-sm leading-relaxed transition-colors lg:mx-auto lg:max-w-[15rem]",
                  selected ? "text-ink-2 lg:text-on-night-2" : "text-on-night-3",
                )}
              >
                {t(`landing.control.${level}Body`, { app: config.appName })}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function ControlSection() {
  const { t } = useI18n();
  return (
    <section id="control" aria-labelledby="control-title" className={cn("mx-auto max-w-[90rem] scroll-mt-6 pt-24 lg:pt-40", pageGutter)}>
      <div className="on-night rounded-horizon bg-night px-5 py-12 text-white sm:px-10 lg:px-18 lg:py-24">
        <Reveal>
          <h2 id="control-title" className={sectionTitle}>
            {t("landing.control.title")}
          </h2>
          <p className="mt-5 max-w-2xl text-lg leading-relaxed text-on-night-2">{t("landing.control.body")}</p>
        </Reveal>
        <LevelTrack />
        <ul className="mt-16 grid gap-8 sm:grid-cols-2 lg:mt-20 lg:grid-cols-4">
          {promises.map((promise, index) => (
            <li key={promise}>
              <Reveal delay={index * 90}>
                <LimeCheck size="lg" />
                <h3 className="mt-4 font-semibold">{t(`landing.control.${promise}Title`)}</h3>
                <p className="mt-1.5 text-[0.9375rem] leading-relaxed text-on-night-2">{t(`landing.control.${promise}Body`)}</p>
              </Reveal>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
