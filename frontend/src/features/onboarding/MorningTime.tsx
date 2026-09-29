import { useEffect, useId, useRef, useState } from "react";
import type { Preferences } from "@/api/types";
import { useI18n } from "@/i18n";
import { announce } from "@/lib/announce";
import { errorMessage } from "@/lib/errorMessage";
import { useSavePreferences } from "./queries";

const hour = (value: number) => `${String(value).padStart(2, "0")}:00`;
export function MorningTimeField({
  value,
  onChange,
  allowOff = false,
}: {
  value: number | null;
  onChange: (value: number | null) => void;
  allowOff?: boolean;
}) {
  const { t } = useI18n();
  const id = useId();
  return (
    <>
      <label className="sr-only" htmlFor={id}>
        {t("onboarding.done.timeLabel")}
      </label>
      <select
        id={id}
        value={value ?? (allowOff ? "off" : 9)}
        onChange={(event) => onChange(event.target.value === "off" ? null : Number(event.target.value))}
        className="h-11 cursor-pointer rounded-full bg-surface px-4 font-semibold text-ink tabular-nums outline-none focus-visible:shadow-[0_0_0_3px_var(--d09-lime)]"
      >
        {allowOff && <option value="off">{t("profile.preferences.off")}</option>}
        {Array.from({ length: 24 }, (_, n) => (
          <option key={n} value={n}>
            {hour(n)}
          </option>
        ))}
      </select>
    </>
  );
}

/** Inline picker on the final onboarding screen. */
export function MorningTime({ preferences }: { preferences: Preferences }) {
  const i18n = useI18n();
  const { t } = i18n;
  const [open, setOpen] = useState(false);
  const save = useSavePreferences();
  const select = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (open) select.current?.querySelector("select")?.focus();
  }, [open]);
  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)} className="min-h-11 cursor-pointer font-semibold text-ink-2 hover:text-ink">
        {t("onboarding.done.changeTime")}
      </button>
    );
  return (
    <span ref={select} className="flex animate-fade-in items-center gap-3">
      <span className="font-semibold text-ink-2">{t("onboarding.done.timeLabel")}</span>
      <MorningTimeField
        value={preferences.digestHour}
        onChange={(digestHour) =>
          save.mutate(
            { ...preferences, digestHour },
            {
              onSuccess: () => announce(t("onboarding.done.timeSaved", { time: hour(digestHour ?? 9) })),
              onError: (error) => announce(errorMessage(i18n, error)),
            },
          )
        }
      />
    </span>
  );
}
