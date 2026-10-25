import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import type { Preferences, TodayView } from "@/api/types";
import { Button } from "@/components/Button";
import { QueryState, Skeleton } from "@/components/States";
import { Chip } from "@/features/onboarding/parts";
import { useProfile } from "@/features/onboarding/queries";
import { authConfigQueryOptions } from "@/features/session/queries";
import { useI18n } from "@/i18n";
import { errorMessage } from "@/lib/errorMessage";
import { formatSalary, manualVacancy, workFormat, workSchedule } from "./format";
import { useAddVacancy } from "./queries";

export function RulesPanel({ today }: { today?: TodayView }) {
  const { t, tCode, formatNumber } = useI18n();
  const profile = useProfile();
  const leftOut = today?.overnight.leftOut ?? [];
  const max = Math.max(1, ...leftOut.map((item) => item.count));
  return (
    <aside className="min-w-0 space-y-10 lg:w-[22rem]">
      <QueryState query={profile} loading={<Skeleton className="h-48" />}>
        {(data) => <Rules preferences={data.preferences} />}
      </QueryState>
      {leftOut.length > 0 && (
        <section>
          <h2 className="mb-5 text-[0.9375rem] font-semibold text-ink-3">{t("jobs.rules.leftOut")}</h2>
          <ul className="space-y-5">
            {leftOut.map((item) => (
              <li key={item.code}>
                <div className="mb-2 flex justify-between gap-4 text-[0.9375rem]">
                  <span className="text-ink-2">{tCode("jobs.leftOut", item.code) ?? t("jobs.leftOut.fallback")}</span>
                  <span className="tabular-nums">{formatNumber(item.count)}</span>
                </div>
                <div aria-hidden="true" className="h-1 rounded-full bg-ink/10">
                  <div
                    className={`h-full rounded-full ${item.code === "likely_scam" ? "bg-apricot" : "bg-ink"}`}
                    style={{ width: `${(item.count / max) * 100}%` }}
                  />
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
      <AddVacancy />
    </aside>
  );
}

function Rules({ preferences: p }: { preferences: Preferences }) {
  const i18n = useI18n();
  const { t } = i18n;
  const salary = p.salaryMin
    ? formatSalary({ salaryMin: p.salaryMin, salaryMax: null, salaryCurrency: p.salaryCurrency, salaryPeriod: p.salaryPeriod }, i18n)
    : null;
  const place = [...p.locations, ...p.workFormats.map((value) => workFormat(value, t))].filter(Boolean).join(` ${t("jobs.rules.or")} `);
  return (
    <div>
      <div className="mb-4 flex items-center justify-between gap-4">
        <h2 className="text-[0.9375rem] font-semibold text-ink-3">{t("jobs.rules.title")}</h2>
        <Link to="/profile/preferences" className="inline-flex min-h-11 items-center text-sm font-semibold">
          {t("jobs.rules.edit")}
        </Link>
      </div>
      <p className="mb-4 text-sm text-ink-3">{t("candidateRules.help")}</p>
      {!p.hardRules && <p className="mb-4 text-sm text-apricot-ink">{t("candidate.notes.legacy_rules_clarify")}</p>}
      <div className="flex flex-wrap gap-2">
        {[
          ...p.targetRoles,
          salary && [salary.amount, salary.period].filter(Boolean).join(" "),
          place,
          ...p.schedules.map((value) => workSchedule(value, t)),
        ]
          .filter(Boolean)
          .map((value, index) => (
            <span key={index} className="max-w-full rounded-full bg-surface px-4 py-3 text-[0.9375rem] font-medium wrap-break-word">
              {value}
            </span>
          ))}
      </div>
      {(p.blockedCompanies.length > 0 || p.dealBreakers.length > 0) && (
        <section className="mt-10">
          <h2 className="mb-4 text-[0.9375rem] font-semibold text-ink-3">{t("jobs.rules.never")}</h2>
          <div className="flex flex-wrap gap-2">
            {[...p.blockedCompanies, ...p.dealBreakers].map((value, index) => (
              <Chip key={index} tone="apricot" removeLabel="">
                {value}
              </Chip>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function AddVacancy() {
  const i18n = useI18n();
  const { t } = i18n;
  const auth = useQuery(authConfigQueryOptions).data;
  const add = useAddVacancy();
  const navigate = useNavigate();
  const [value, setValue] = useState("");
  const [short, setShort] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const hash = useRouterState({ select: (state) => state.location.hash });
  useEffect(() => {
    if (hash === "add") {
      const frame = requestAnimationFrame(() => {
        field.current?.focus();
      });
      return () => cancelAnimationFrame(frame);
    }
  }, [hash]);
  return (
    <section id="add" className="scroll-mt-8">
      <h2 className="mb-4 font-semibold">{t("jobs.add.title")}</h2>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const body = manualVacancy(value);
          setShort(!body);
          if (body) add.mutate(body, { onSuccess: ({ vacancyId }) => void navigate({ to: "/jobs/$vacancyId", params: { vacancyId } }) });
        }}
        className="space-y-3"
      >
        <label htmlFor="add-vacancy" className="block text-sm text-ink-3">
          {t("jobs.add.label")}
        </label>
        <textarea
          ref={field}
          id="add-vacancy"
          rows={4}
          value={value}
          maxLength={20000}
          disabled={add.isPending}
          onChange={(event) => {
            setValue(event.target.value);
            setShort(false);
          }}
          aria-invalid={short || !!add.error}
          aria-describedby={short || add.error ? "add-vacancy-error" : undefined}
          className="w-full resize-y rounded-panel bg-surface p-4 text-[0.9375rem]"
        />
        {short || add.error ? (
          <p id="add-vacancy-error" role="alert" className="text-sm text-danger">
            {short ? t("jobs.add.short") : errorMessage(i18n, add.error)}
          </p>
        ) : null}
        <Button type="submit" busy={add.isPending}>
          {t("jobs.add.check")}
        </Button>
        {add.isPending && (
          <p role="status" className="text-sm text-ink-3">
            {t("jobs.add.reading")}
          </p>
        )}
      </form>
      {auth?.telegramEnabled && auth.botUsername && (
        <p className="mt-4 text-sm leading-relaxed text-ink-3">{t("jobs.add.telegram", { bot: auth.botUsername })}</p>
      )}
    </section>
  );
}
