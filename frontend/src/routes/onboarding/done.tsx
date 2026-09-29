import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useId, useRef, useState } from "react";
import type { Preferences } from "@/api/types";
import { DotField } from "@/components/DotField";
import { Icon } from "@/components/Icon";
import { MatchStack } from "@/features/onboarding/MatchStack";
import { NextLink } from "@/features/onboarding/parts";
import { useProfile, useSavePreferences, useToday } from "@/features/onboarding/queries";
import { stackItems } from "@/features/onboarding/stack";
import { useMe } from "@/features/session/queries";
import { useI18n } from "@/i18n";
import { announce } from "@/lib/announce";
import { cn } from "@/lib/cn";
import { errorMessage } from "@/lib/errorMessage";
import { useCountUp } from "@/lib/motion";
import { useDocumentTitle } from "@/lib/useDocumentTitle";

export const Route = createFileRoute("/onboarding/done")({
  staticData: { setupStep: "done" },
  component: DoneStep,
});

const hour = (value: number) => `${String(value).padStart(2, "0")}:00`;

/**
 * "You're set" (D09 O06). The first matching run starts when preferences are saved, so the numbers
 * and the stack fill in as it finishes; until then the page says it is still checking.
 */
function DoneStep() {
  const { t } = useI18n();
  const me = useMe().data;
  const profile = useProfile();
  const today = useToday({ waitForFirstRun: true });
  useDocumentTitle(t("onboarding.done.eyebrow"));

  const first = me?.displayName?.trim().split(/\s+/)[0];
  const digestHour = profile.data?.preferences.digestHour ?? null;
  const time = digestHour === null ? null : hour(digestHour);
  const lead = !time
    ? t("onboarding.done.leadNoTime")
    : me?.telegram.linked
      ? t("onboarding.done.lead", { time })
      : t("onboarding.done.leadWeb", { time });
  const items = today.data ? stackItems(today.data, (format) => formatName(t, format)) : [];

  return (
    <>
      <div className="flex flex-1 flex-col justify-center px-4 pt-6 pb-12 sm:px-10 lg:w-1/2 lg:px-[4.5rem] lg:pb-20">
        <div className="max-w-[36rem]">
          <p className="animate-rise text-[0.9375rem] font-semibold text-lime-deep">{t("onboarding.done.eyebrow")}</p>
          <h1 className="mt-3 animate-rise font-display text-display-lg font-medium [animation-delay:100ms] sm:text-[4rem] sm:leading-[1.02] sm:tracking-[-0.045em] xl:text-[4.75rem]">
            {first ? t("onboarding.done.title", { name: first }) : t("onboarding.done.titleNoName")}
          </h1>
          <p className="mt-6 animate-rise text-lg leading-relaxed text-ink-2 [animation-delay:200ms] sm:text-xl">{lead}</p>
          <Stats today={today.data} className="mt-10 animate-rise [animation-delay:300ms]" />
          <div className="mt-8 flex animate-rise flex-wrap items-center gap-x-6 gap-y-3 [animation-delay:400ms]">
            <NextLink to="/today">{t("onboarding.done.see")}</NextLink>
            {profile.data && <MorningTime preferences={profile.data.preferences} />}
          </div>
        </div>
      </div>

      <aside
        aria-label={t("onboarding.done.panel")}
        className="on-night fixed top-4 right-4 bottom-4 hidden w-[calc(50%-1.5rem)] flex-col justify-center overflow-hidden rounded-horizon bg-night p-14 lg:flex xl:p-20"
      >
        <DotField className="absolute inset-x-14 top-14 h-1/2 xl:inset-x-20" />
        <div className="relative mt-[22vh]">
          {items.length > 0 ? (
            <MatchStack items={items} total={(today.data?.prepared.length ?? 0) + (today.data?.topMatches.length ?? 0)} />
          ) : (
            <p className="flex items-center justify-center gap-3 text-[0.9375rem] text-apricot">
              <span aria-hidden="true" className="size-2 animate-breathe rounded-full bg-apricot" />
              {t("onboarding.done.reading")}
            </p>
          )}
        </div>
      </aside>
    </>
  );
}

function formatName(t: ReturnType<typeof useI18n>["t"], format: string): string {
  if (format === "office" || format === "hybrid" || format === "remote") return t(`onboarding.prefs.${format}`).toLowerCase();
  return format;
}

/** "412 read → 6 fit you → 3 ready now", counting up once the first run has numbers. */
function Stats({ today, className }: { today: ReturnType<typeof useToday>["data"]; className?: string }) {
  const { t } = useI18n();
  const found = !!today && today.overnight.newVacancies > 0;
  const read = useCountUp(today?.overnight.newVacancies ?? 0, { start: found, duration: 1600 });
  const fit = useCountUp(today?.overnight.newMatches ?? 0, { start: found, duration: 1600 });
  const ready = useCountUp(today?.prepared.length ?? 0, { start: found, duration: 1600 });

  return (
    <div className={cn("rounded-card bg-surface p-6 sm:p-8", className)}>
      <p role="status" className="flex items-center gap-2.5 text-ink-2">
        {!found && <span aria-hidden="true" className="size-2 shrink-0 animate-breathe rounded-full bg-lime-deep" />}
        {found ? t("onboarding.done.checked") : t("onboarding.done.checking")}
      </p>
      <dl className="mt-5 flex items-start gap-3 sm:gap-5">
        {[
          { value: read, label: t("onboarding.done.read") },
          { value: fit, label: t("onboarding.done.fit") },
          { value: ready, label: t("onboarding.done.readyNow"), lime: true },
        ].map(({ value, label, lime }, index) => (
          <div key={label} className="flex items-start gap-3 sm:gap-5">
            {index > 0 && <Icon name="arrowRight" aria-hidden="true" className="mt-3 shrink-0 text-ink-4" />}
            <div className="flex flex-col-reverse">
              <dt className="mt-1 text-sm text-ink-3">{label}</dt>
              <dd
                className={cn(
                  "font-display text-[2rem] leading-none font-medium tabular-nums sm:text-[2.5rem]",
                  lime && found && "text-lime-deep",
                  !found && "text-ink-4",
                )}
              >
                {found ? value : "—"}
              </dd>
            </div>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** "Change the morning time": when the daily shortlist arrives (on the hour; the API stores hours). */
function MorningTime({ preferences }: { preferences: Preferences }) {
  const i18n = useI18n();
  const { t } = i18n;
  const [open, setOpen] = useState(false);
  const save = useSavePreferences();
  const id = useId();
  const select = useRef<HTMLSelectElement>(null);

  // Opening the picker is the person's own action, so the picker takes focus.
  useEffect(() => {
    if (open) select.current?.focus();
  }, [open]);

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="min-h-11 cursor-pointer font-semibold text-ink-2 hover:text-ink">
        {t("onboarding.done.changeTime")}
      </button>
    );
  }
  return (
    <span className="flex animate-fade-in items-center gap-3">
      <label htmlFor={id} className="font-semibold text-ink-2">
        {t("onboarding.done.timeLabel")}
      </label>
      <select
        id={id}
        ref={select}
        value={preferences.digestHour ?? 9}
        disabled={save.isPending}
        onChange={(event) => {
          const digestHour = Number(event.target.value);
          save.mutate(
            { ...preferences, digestHour },
            {
              onSuccess: () => announce(t("onboarding.done.timeSaved", { time: hour(digestHour) })),
              onError: (error) => announce(errorMessage(i18n, error)),
            },
          );
        }}
        className="h-11 cursor-pointer rounded-full bg-surface px-4 font-semibold text-ink tabular-nums outline-none focus-visible:shadow-[0_0_0_3px_var(--d09-lime)]"
      >
        {Array.from({ length: 24 }, (_, value) => (
          <option key={value} value={value}>
            {hour(value)}
          </option>
        ))}
      </select>
    </span>
  );
}
