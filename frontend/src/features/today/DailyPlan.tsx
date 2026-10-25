import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, unwrap } from "@/api/client";
import type { paths } from "@/api/schema";
import { Button } from "@/components/Button";
import { QueryState, Skeleton } from "@/components/States";
import { discoveryInput } from "@/features/jobs/DiscoveryControls";
import { useI18n } from "@/i18n";
import { errorMessage } from "@/lib/errorMessage";
import { useEffect } from "react";
import { featureEvent } from "@/features/admin/featureEvents";
import { useNow } from "@/lib/useNow";

type Plan = paths["/api/v1/daily-plan"]["get"]["responses"][200]["content"]["application/json"];
type Action = Plan["primary"][number];
const key = ["daily-plan"];
export function DailyPlan() {
  const i18n = useI18n();
  const { t } = i18n;
  const client = useQueryClient();
  const now = useNow(60000);
  const query = useQuery({ queryKey: key, queryFn: () => unwrap(api.GET("/api/v1/daily-plan")), refetchInterval: 60000 });
  useEffect(() => {
    featureEvent("plan_opened");
  }, []);
  const settings = useMutation({
    mutationFn: (body: { budget: 5 | 15 | 30; timezone?: string }) => unwrap(api.PUT("/api/v1/daily-plan/settings", { body })),
    onSuccess: (data) => client.setQueryData(key, data),
  });
  const choice = useMutation({
    mutationFn: (body: { actionKey: string; revision: string; choice: "snooze" | "dismiss" | "restore"; until?: string }) =>
      unwrap(api.POST("/api/v1/daily-plan/choice", { body })),
    onSuccess: (data) => client.setQueryData(key, data),
  });
  const change = (a: Action, value: "snooze" | "dismiss" | "restore") =>
    choice.mutate({
      actionKey: a.id,
      revision: a.revision,
      choice: value,
      ...(value === "snooze" ? { until: new Date(now + 86400000).toISOString() } : {}),
    });
  const renderAction = (a: Action, hidden = false) => (
    <li key={a.id} className="min-w-0 rounded-panel bg-surface p-5">
      <p className="text-sm text-ink-3">
        {t("candidate.minutes", { n: a.minutes })} · {t(`candidate.${a.readiness === "needs_you" ? "clarify" : a.readiness}`)}
      </p>
      <h3 className="mt-2 font-semibold wrap-anywhere">{a.title || t("candidate.explore")}</h3>
      <p className="mt-2 text-sm leading-relaxed">
        {t(
          `candidate.${(["interview_soon", "deadline_soon", "check_submission", "failed_submission", "application_prepared", "follow_up_due", "useful_clarification", "explore_opportunities"] as const).find((r) => r === a.reason) ?? "next"}`,
        )}
      </p>
      {a.dueAt && (
        <p className="mt-2 text-sm text-ink-3">
          {new Intl.DateTimeFormat(i18n.locale, { timeZone: query.data?.timezone, dateStyle: "medium", timeStyle: "short" }).format(
            new Date(a.dueAt),
          )}
        </p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        {hidden ? (
          <Button variant="secondary" busy={choice.isPending} onClick={() => change(a, "restore")}>
            {t("candidate.restore")}
          </Button>
        ) : (
          <>
            <a href={a.destination} className="inline-flex min-h-11 items-center rounded-full bg-ink px-5 py-2 font-semibold text-white">
              {t("candidate.open")}
            </a>
            <Button variant="quiet" busy={choice.isPending} onClick={() => change(a, "snooze")}>
              {t("candidate.snooze")}
            </Button>
            <Button variant="quiet" busy={choice.isPending} onClick={() => change(a, "dismiss")}>
              {t("candidate.dismiss")}
            </Button>
          </>
        )}
      </div>
    </li>
  );
  return (
    <section className="my-9 min-w-0" aria-label={t("candidate.planTitle")}>
      <h2 id="daily-plan-title" className="font-display text-display-sm font-medium">
        {t("candidate.planTitle")}
      </h2>
      <p className="mt-3 max-w-2xl text-ink-3">{t("candidate.planHelp")}</p>
      <QueryState query={query} loading={<Skeleton className="mt-5 h-40" />}>
        {(plan) => (
          <>
            <div className="my-5 flex flex-wrap items-end gap-4">
              <label>
                {t("candidate.budget")}
                <select
                  className={discoveryInput}
                  aria-label={t("candidate.budget")}
                  value={plan.budget}
                  onChange={(e) => settings.mutate({ budget: Number(e.target.value) as 5 | 15 | 30 })}
                  disabled={settings.isPending}
                >
                  {([5, 15, 30] as const).map((n) => (
                    <option key={n} value={n}>
                      {t("candidate.minutes", { n })}
                    </option>
                  ))}
                </select>
              </label>
              <form
                className="flex w-full min-w-0 flex-wrap items-end gap-3 sm:w-auto"
                key={plan.timezone}
                onSubmit={(e) => {
                  e.preventDefault();
                  settings.mutate({ budget: plan.budget as 5 | 15 | 30, timezone: String(new FormData(e.currentTarget).get("timezone")) });
                }}
              >
                <label className="min-w-0 flex-1 basis-56">
                  {t("candidate.timezone")}
                  <input name="timezone" className={discoveryInput} defaultValue={plan.timezone} maxLength={100} required />
                </label>
                <Button type="submit" variant="secondary" busy={settings.isPending}>
                  {t("candidate.applyTimezone")}
                </Button>
              </form>
            </div>
            {plan.paused && <p className="mb-4 text-apricot-ink">{t("candidate.pausedPlan")}</p>}
            {!plan.primary.length && <p>{t("candidate.emptyPlan")}</p>}
            <ol className="grid min-w-0 gap-3 lg:grid-cols-3">{plan.primary.map((a) => renderAction(a))}</ol>
            {plan.urgentOverflow.length > 0 && (
              <div className="mt-6">
                <h3 className="font-semibold text-danger">{t("candidate.urgent")}</h3>
                <ol className="mt-3 grid gap-3 lg:grid-cols-3">{plan.urgentOverflow.map((a) => renderAction(a))}</ol>
              </div>
            )}
            {plan.hidden.length > 0 && (
              <details className="mt-5">
                <summary className="min-h-11 cursor-pointer py-3 font-semibold">
                  {t("candidate.hidden")} ({plan.hidden.length})
                </summary>
                <ul className="grid gap-3 lg:grid-cols-3">{plan.hidden.map((a) => renderAction(a, true))}</ul>
              </details>
            )}
          </>
        )}
      </QueryState>
      {(settings.error || choice.error) && (
        <p role="alert" className="mt-4 text-danger">
          {errorMessage(i18n, settings.error ?? choice.error)}
        </p>
      )}
    </section>
  );
}
