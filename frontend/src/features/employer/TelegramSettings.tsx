import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useId, useState, type FormEvent } from "react";
import { Button } from "@/components/Button";
import { QueryState, Skeleton } from "@/components/States";
import { useI18n } from "@/i18n";
import { rich } from "@/i18n/rich";
import { announce } from "@/lib/announce";
import { cn } from "@/lib/cn";
import { errorMessage } from "@/lib/errorMessage";
import { fieldClass } from "./CompanyForm";
import { memberSettingsQueryOptions, useSaveMemberSettings, type MemberSettings } from "./queries";

const NOTIFY = ["instant", "brief", "off"] as const;
const DAYS = ["weekdays", "daily"] as const;
/** Whole hours only: the brief job runs once an hour. */
const BRIEF_HOURS = Array.from({ length: 24 }, (_, h) => `${String(h).padStart(2, "0")}:00`);

/**
 * What this member hears in Telegram about the company (HIRING_PLAN.md H5): every new applicant, only the morning
 * brief, or nothing; the brief's hour and days. Each member chooses for themselves, so it works for every role and
 * also while the company is suspended.
 */
export function TelegramSettings({ company, telegramLinked }: { company: { id: string; name: string }; telegramLinked: boolean }) {
  const { t } = useI18n();
  const query = useQuery(memberSettingsQueryOptions(company.id));
  return (
    <section aria-labelledby="telegram-settings-title" className="rounded-card bg-surface p-5 sm:p-6">
      <h2 id="telegram-settings-title" className="text-xl font-semibold">
        {t("employer.telegram.title")}
      </h2>
      <p className="mt-2 text-[0.9375rem] leading-relaxed text-ink-2">{t("employer.telegram.lead", { company: company.name })}</p>
      {!telegramLinked && (
        <p className="mt-4 rounded-panel bg-apricot-soft px-4 py-3 text-[0.9375rem] leading-relaxed text-apricot-ink">
          {rich(t("employer.telegram.notLinked"), {
            link: (chunk) => (
              <Link to="/settings/account" className="font-semibold underline">
                {chunk}
              </Link>
            ),
          })}
        </p>
      )}
      <div className="mt-5">
        <QueryState query={query} loading={<Skeleton className="h-72" />}>
          {/* Keyed by company so switching companies starts from that company's saved settings. */}
          {(settings) => <SettingsForm key={company.id} companyId={company.id} saved={settings} />}
        </QueryState>
      </div>
    </section>
  );
}

function SettingsForm({ companyId, saved: initial }: { companyId: string; saved: MemberSettings }) {
  const i18n = useI18n();
  const { t } = i18n;
  const id = useId();
  const save = useSaveMemberSettings(companyId);
  const [draft, setDraft] = useState<MemberSettings>(initial);
  const [saved, setSaved] = useState(false);
  const change = (next: Partial<MemberSettings>) => {
    setSaved(false);
    setDraft((d) => ({ ...d, ...next }));
  };
  const noBrief = draft.notify === "off";

  function submit(event: FormEvent) {
    event.preventDefault();
    save.mutate(draft, {
      onSuccess: (next) => {
        setDraft(next);
        setSaved(true);
        announce(t("employer.telegram.saved"));
      },
    });
  }

  return (
    <form onSubmit={submit} noValidate>
      <fieldset disabled={save.isPending} className="min-w-0 space-y-5">
        <fieldset className="min-w-0">
          <legend className="mb-2 text-sm font-semibold">{t("employer.telegram.notify.label")}</legend>
          <div className="grid gap-2">
            {NOTIFY.map((notify) => (
              <label
                key={notify}
                className={cn(
                  "grid cursor-pointer grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3 rounded-panel px-4 py-3 transition-colors has-[:focus-visible]:shadow-[0_0_0_3px_var(--d09-lime)]",
                  draft.notify === notify ? "bg-lime-soft" : "bg-canvas hover:bg-lime-soft/60",
                )}
              >
                <input
                  type="radio"
                  name={`${id}-notify`}
                  value={notify}
                  checked={draft.notify === notify}
                  onChange={() => change({ notify })}
                  className="row-span-2 mt-1 size-4 accent-[var(--d09-ink)]"
                />
                <span className="font-semibold">{t(`employer.telegram.notify.${notify}`)}</span>
                <span className="text-[0.8125rem] leading-relaxed text-ink-3">{t(`employer.telegram.notify.${notify}Help`)}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <div className="grid gap-5 sm:grid-cols-2">
          <div className="min-w-0">
            <label htmlFor={`${id}-time`} className="mb-2 block text-sm font-semibold">
              {t("employer.telegram.time")}
            </label>
            <select
              id={`${id}-time`}
              value={draft.briefTime}
              disabled={noBrief}
              onChange={(e) => change({ briefTime: e.target.value })}
              aria-describedby={`${id}-time-hint`}
              className={cn(fieldClass, "cursor-pointer appearance-none disabled:cursor-default")}
            >
              {BRIEF_HOURS.map((hour) => (
                <option key={hour} value={hour}>
                  {hour}
                </option>
              ))}
            </select>
            <p id={`${id}-time-hint`} className="mt-1.5 text-[0.8125rem] text-ink-3">
              {t("employer.telegram.timeHint")}
            </p>
          </div>
          <div className="min-w-0">
            <label htmlFor={`${id}-days`} className="mb-2 block text-sm font-semibold">
              {t("employer.telegram.days.label")}
            </label>
            <select
              id={`${id}-days`}
              value={draft.briefDays}
              disabled={noBrief}
              onChange={(e) => change({ briefDays: e.target.value as MemberSettings["briefDays"] })}
              className={cn(fieldClass, "cursor-pointer appearance-none disabled:cursor-default")}
            >
              {DAYS.map((days) => (
                <option key={days} value={days}>
                  {t(`employer.telegram.days.${days}`)}
                </option>
              ))}
            </select>
          </div>
        </div>
      </fieldset>
      <div className="mt-6 flex flex-wrap items-center gap-4">
        <Button type="submit" busy={save.isPending}>
          {t("employer.telegram.save")}
        </Button>
        {saved && !save.isPending && <p className="text-[0.9375rem] text-lime-ink">{t("employer.telegram.saved")}</p>}
        {save.isError && (
          <p role="alert" className="text-[0.9375rem] text-danger">
            {errorMessage(i18n, save.error)}
          </p>
        )}
      </div>
    </form>
  );
}
