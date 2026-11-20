import { createFileRoute, Link } from "@tanstack/react-router";
import type { TodayView } from "@/api/types";
import { Button } from "@/components/Button";
import { Icon } from "@/components/Icon";
import { QueryState, Skeleton } from "@/components/States";
import { assistantMode, useAssistant, useSetPaused } from "@/features/assistant/queries";
import { useFeed } from "@/features/jobs/queries";
import { useToday } from "@/features/onboarding/queries";
import { Horizon } from "@/features/today/Horizon";
import { headlineState, stackItems } from "@/features/today/today";
import { TodayInvites } from "@/features/today/TodayInvites";
import { TodayOffers } from "@/features/today/TodayOffers";
import { TodayStack } from "@/features/today/TodayStack";
import { DailyPlan } from "@/features/today/DailyPlan";
import { useI18n } from "@/i18n";
import { announce } from "@/lib/announce";
import { formatDate, greetingFor } from "@/lib/dates";
import { errorMessage } from "@/lib/errorMessage";
import { useDocumentTitle } from "@/lib/useDocumentTitle";
import { useNow } from "@/lib/useNow";

export const Route = createFileRoute("/_app/today")({
  component: Page,
});

function Page() {
  const { t } = useI18n();
  const today = useToday();
  useDocumentTitle(t("nav.today"));
  return (
    <QueryState
      query={today}
      loading={
        <div className="space-y-6 pt-8">
          <div className="grid gap-8 lg:grid-cols-2">
            <div className="space-y-5">
              <Skeleton className="h-8 w-2/3" />
              <Skeleton className="h-32" />
              <Skeleton className="h-20" />
            </div>
            <Skeleton className="h-80" />
          </div>
          <Skeleton className="h-64 rounded-horizon" />
        </div>
      }
    >
      {(data) => <Today today={data} />}
    </QueryState>
  );
}

function Today({ today }: { today: TodayView }) {
  const i18n = useI18n();
  const { t, locale } = i18n;
  const now = useNow(60_000);
  const date = new Date(now);
  const assistant = useAssistant().data;
  const resume = useSetPaused();
  const feed = useFeed("new");
  const count = feed.data?.pages[0]?.counts.new;
  const state = headlineState(today);
  const items = stackItems(today);
  const firstName = today.name?.trim().split(/\s+/)[0];
  const greeting = greetingFor(date.getHours());
  const title =
    state === "matches" &&
    today.topMatches.some((m) => m.assessment) &&
    today.topMatches.every((m) => !m.assessment || m.assessment.confidence === "limited")
      ? t("candidate.preliminary")
      : state === "nothing"
        ? t("today.title.nothing")
        : t(`today.title.${state}`, { count: state === "prepared" ? today.prepared.length : today.topMatches.length });
  return (
    <div className="pt-5 lg:pt-9">
      <DailyPlan />
      <div className="grid min-w-0 items-center gap-x-12 gap-y-7 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] xl:gap-x-20">
        <div className="min-w-0 lg:col-start-1 lg:row-start-1">
          <p className="mb-7 text-[0.9375rem] text-ink-3">
            {firstName ? t(`today.greeting.${greeting}`, { name: firstName }) : t(`today.greetingPlain.${greeting}`)} ·{" "}
            {formatDate(date, locale, { weekday: "long", day: "numeric", month: "long" })}
          </p>
          {today.paused && (
            <div className="mb-6 rounded-panel bg-apricot-soft p-5">
              <p className="text-apricot-ink">{t("today.paused")}</p>
              <Button
                variant="secondary"
                className="mt-3"
                busy={resume.isPending}
                onClick={() => resume.mutate(false, { onSuccess: () => announce(t("assistant.announceResumed")) })}
              >
                {t("assistant.resume")}
              </Button>
              {resume.error && (
                <p role="alert" className="mt-3 text-sm text-danger">
                  {errorMessage(i18n, resume.error)}
                </p>
              )}
            </div>
          )}
          <TodayOffers />
          <TodayInvites />
          <h1 className="font-display text-display-md font-medium lg:text-display-xl">{title}</h1>
          <p className="mt-7 max-w-xl text-lg leading-relaxed text-ink-2">
            {t(`today.lead.${state}`, { vacancies: today.overnight.newVacancies, count: today.prepared.length })}
            {state === "prepared" && ` ${t(assistant && assistantMode(assistant) === "autopilot" ? "today.autopilot" : "today.approval")}`}
          </p>
          {state === "nothing" && (
            <div className="mt-5 flex flex-wrap gap-x-6 gap-y-1 text-sm font-semibold">
              <Link to="/profile/preferences" className="inline-flex min-h-11 items-center">
                {t("today.checkRules")}
              </Link>
              <Link to="/jobs" search={{ tab: "new" }} hash="add" className="inline-flex min-h-11 items-center">
                {t("today.addJob")}
              </Link>
            </div>
          )}
        </div>
        {items.length > 0 && (
          <div className="min-w-0 lg:col-start-2 lg:row-span-2 lg:row-start-1">
            <TodayStack items={items} />
          </div>
        )}
        <div className="min-w-0 lg:col-start-1 lg:row-start-2">
          <Link to="/jobs" search={{ tab: "new" }} className="inline-flex min-h-11 items-center gap-3 font-semibold">
            {count === undefined ? t("today.allMatchesLoading") : t("today.allMatches", { count })}
            <Icon name="arrowRight" />
          </Link>
          <ul className="mt-3 space-y-2">
            {(["failed", "unconfirmed", "scheduled"] as const).map(
              (key) =>
                today.needsYou[key] > 0 && (
                  <li key={key}>
                    <Link
                      to="/applications"
                      className={`inline-flex min-h-11 items-center gap-3 text-sm ${key === "scheduled" ? "text-lime-ink" : "text-apricot-ink"}`}
                    >
                      <span
                        aria-hidden="true"
                        className={`size-2 shrink-0 rounded-full ${key === "scheduled" ? "bg-lime-deep" : "bg-apricot"}`}
                      />
                      {t(`today.needs.${key}`, { count: today.needsYou[key] })}
                    </Link>
                  </li>
                ),
            )}
          </ul>
        </div>
      </div>
      <Horizon today={today} now={now} />
    </div>
  );
}
