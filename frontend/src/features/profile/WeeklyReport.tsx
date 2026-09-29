import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { ApplicationListItem } from "@/api/types";
import { useI18n } from "@/i18n";
import { errorMessage } from "@/lib/errorMessage";
import { weeklyReportOptions } from "./queries";

export function WeeklyReportCard({ applications }: { applications: ApplicationListItem[] }) {
  const i18n = useI18n();
  const { t } = i18n;
  const report = useQuery(weeklyReportOptions);
  if (report.error)
    return (
      <p role="alert" className="mt-10 text-sm text-danger">
        {errorMessage(i18n, report.error)}{" "}
        <button type="button" className="min-h-11 font-semibold underline" onClick={() => void report.refetch()}>
          {t("states.retry")}
        </button>
      </p>
    );
  const data = report.data;
  if (!data || (Object.values(data.current).every((n) => n === 0) && data.suggestions.length === 0)) return null;
  const keys = ["matched", "applied", "responses", "interviews"] as const;
  const firstWaiting = applications.find((item) => ["submitted", "viewed"].includes(item.status));
  return (
    <section className="mt-12">
      <h2 className="mb-4 text-[0.9375rem] font-semibold text-ink-3">{t("applications.weekly.title")}</h2>
      <div className="rounded-card bg-surface p-6 sm:p-8">
        <div className="grid grid-cols-2 gap-6 sm:grid-cols-4">
          {keys.map((key) => {
            const change = data.current[key] - data.previous[key];
            return (
              <div key={key}>
                <p className="font-display text-[2.25rem] tabular-nums">{data.current[key]}</p>
                <p className="text-sm text-ink-3">{t(`applications.weekly.${key}`)}</p>
                <p className={`mt-1 text-sm font-semibold tabular-nums ${change > 0 ? "text-lime-deep" : "text-ink-3"}`}>
                  {change > 0 ? `+${change}` : change < 0 ? `−${Math.abs(change)}` : "—"}
                </p>
              </div>
            );
          })}
        </div>
        {data.suggestions.length > 0 && (
          <ul className="mt-7 space-y-3">
            {data.suggestions.map((item, n) => {
              const text = i18n.tCode("applications.weekly.suggestions", item.code, item.params) ?? t("applications.weekly.fallback");
              const to =
                item.code === "review_matches"
                  ? "/jobs"
                  : item.code === "follow_up" && firstWaiting
                    ? "/applications/$applicationId"
                    : ["learn_skill", "add_summary"].includes(item.code)
                      ? "/profile"
                      : null;
              return (
                <li key={n} className="flex items-start gap-2">
                  <span aria-hidden="true" className="mt-2 size-2 shrink-0 rounded-full bg-lime-deep" />
                  <span>
                    {text}{" "}
                    {to === "/jobs" ? (
                      <Link to="/jobs" search={{ tab: "new" }} className="font-semibold underline">
                        {t("applications.weekly.openJobs")}
                      </Link>
                    ) : to === "/profile" ? (
                      <Link to="/profile" className="font-semibold underline">
                        {t("applications.weekly.openProfile")}
                      </Link>
                    ) : to === "/applications/$applicationId" && firstWaiting ? (
                      <Link
                        to="/applications/$applicationId"
                        params={{ applicationId: firstWaiting.id }}
                        className="font-semibold underline"
                      >
                        {t("applications.weekly.openApplication")}
                      </Link>
                    ) : null}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
