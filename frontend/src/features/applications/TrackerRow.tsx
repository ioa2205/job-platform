import { Link } from "@tanstack/react-router";
import type { ApplicationListItem } from "@/api/types";
import { buttonClass } from "@/components/buttonStyles";
import { CompanyTile } from "@/components/CompanyTile";
import { Icon } from "@/components/Icon";
import { useI18n } from "@/i18n";
import { formatAgo, formatDay, formatTime } from "@/lib/dates";
import { employerStatusLine, trackerRow } from "./status";
import { config } from "@/lib/config";

export function TrackerRow({ item, now, undoMinutes }: { item: ApplicationListItem; now: number; undoMinutes?: number }) {
  const i18n = useI18n();
  const { t, locale } = i18n;
  const row = trackerRow(item, now);
  const employerLine = employerStatusLine(item.employer, i18n, item.vacancy.company);
  const detail =
    row.detail === "prepared"
      ? t("applications.tracker.prepared", { ago: formatAgo(item.statusChangedAt, now, locale) })
      : row.detail === "recorded"
        ? t("applications.tracker.recorded", { day: formatDay(item.statusChangedAt, locale) })
        : row.detail === "day"
          ? t("applications.tracker.day", { day: formatDay(item.submittedAt ?? item.statusChangedAt, locale) })
          : row.detail === "undo" && undoMinutes !== undefined
            ? t("applications.tracker.undoUntil", {
                time: formatTime(new Date(Date.parse(item.statusChangedAt) + undoMinutes * 60_000).toISOString(), locale),
              })
            : row.detail
              ? t(`applications.tracker.${row.detail}`)
              : "";
  const next =
    row.followUpDate && Date.parse(row.followUpDate) > now
      ? t("applications.tracker.followNext", { day: formatDay(row.followUpDate, locale) })
      : "";
  const action = row.action;
  return (
    <article className="relative grid min-w-0 gap-4 rounded-card bg-surface px-5 py-4 sm:px-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_auto] lg:items-center">
      <div className="flex min-w-0 items-center gap-3">
        <CompanyTile company={item.vacancy.company} title={item.vacancy.title} />
        <div className="min-w-0">
          <h3 className="font-semibold wrap-break-word">
            <Link to="/applications/$applicationId" params={{ applicationId: item.id }} className="after:absolute after:inset-0">
              {item.vacancy.title}
            </Link>
          </h3>
          <p className="mt-1 text-sm text-ink-3">
            {item.vacancy.company && `${item.vacancy.company} · `}
            {t(`channels.via.${item.channel}`, { app: config.appName })}
          </p>
        </div>
      </div>
      <div className="flex min-w-0 items-start gap-3">
        <span
          aria-hidden="true"
          className={`mt-1.5 size-2.5 shrink-0 rounded-full ${row.dot === "hollow" ? "ring-2 ring-apricot" : row.dot === "lime" ? "bg-lime-deep" : row.dot === "good" ? "bg-lime-deep" : row.dot === "apricot" ? "bg-apricot" : row.dot === "neutral" ? "bg-ink-4" : "bg-transparent"}`}
        />
        <div>
          <p className={`font-semibold ${item.status === "failed" ? "text-danger" : ""}`}>{t(`applications.status.${item.status}`)}</p>
          {detail && <p className="mt-1 text-sm text-ink-3">{detail}</p>}
          {employerLine && <p className="mt-1 text-sm font-semibold text-lime-ink">{employerLine}</p>}
        </div>
      </div>
      <p className="text-sm text-ink-3 lg:pl-0">{next}</p>
      {action && (
        <Link
          to={action === "prepare" ? "/interviews" : "/applications/$applicationId"}
          params={action === "prepare" ? undefined : { applicationId: item.id }}
          className={`relative z-10 ${buttonClass({ variant: ["review", "fix", "update", "prepare"].includes(action) ? "primary" : "secondary" })}`}
        >
          {t(`applications.tracker.${action}`)}
        </Link>
      )}
      {!action && row.group !== "closed" && <Icon name="chevronRight" aria-hidden="true" className="hidden text-ink-3 lg:block" />}
    </article>
  );
}
