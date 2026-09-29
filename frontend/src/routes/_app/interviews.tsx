import { createFileRoute, Link } from "@tanstack/react-router";
import type { Interview } from "@/api/types";
import { buttonClass } from "@/components/buttonStyles";
import { EmptyState, QueryState, Skeleton } from "@/components/States";
import { Brief } from "@/features/interviews/Brief";
import { InterviewHorizon } from "@/features/interviews/InterviewHorizon";
import { PracticeStack } from "@/features/interviews/PracticeStack";
import { featured, splitUpcomingPast } from "@/features/interviews/interviews";
import { useInterviews, useUpdateInterview } from "@/features/interviews/queries";
import { useI18n } from "@/i18n";
import { formatDay, formatTime } from "@/lib/dates";
import { errorMessage } from "@/lib/errorMessage";
import { useDocumentTitle } from "@/lib/useDocumentTitle";
import { useNow } from "@/lib/useNow";

export const Route = createFileRoute("/_app/interviews")({ component: Page });

function Page() {
  const { t } = useI18n();
  const upcoming = useInterviews("upcoming");
  const past = useInterviews("past");
  useDocumentTitle(t("nav.interviews"));
  return (
    <div className="pt-4">
      <header className="mb-8 flex flex-wrap items-center justify-between gap-4">
        <h1 className="font-display text-display-md font-medium lg:text-display-lg">{t("nav.interviews")}</h1>
        <Link to="/interviews/new" search={{ applicationId: undefined }} className={buttonClass({ variant: "secondary" })}>
          {t("interviews.add")}
        </Link>
      </header>
      <QueryState query={upcoming} loading={<Skeleton className="h-80 rounded-horizon" />}>
        {(up) => (
          <QueryState
            query={past}
            loading={<Skeleton className="h-40 rounded-card" />}
            isEmpty={(old) => up.items.length === 0 && old.items.length === 0}
            empty={
              <EmptyState
                title={t("interviews.none")}
                body={t("interviews.noneBody")}
                action={
                  <Link to="/interviews/new" search={{ applicationId: undefined }} className={buttonClass()}>
                    {t("interviews.add")}
                  </Link>
                }
              />
            }
          >
            {(old) => <InterviewList upcoming={up.items} past={old.items} />}
          </QueryState>
        )}
      </QueryState>
    </div>
  );
}

function InterviewList({ upcoming, past }: { upcoming: Interview[]; past: Interview[] }) {
  const { t } = useI18n();
  const now = useNow(60_000);
  const all = splitUpcomingPast(
    [...upcoming, ...past].filter((item, index, array) => array.findIndex((x) => x.id === item.id) === index),
    now,
  );
  const first = featured(all.upcoming, now);
  return (
    <>
      {first && (
        <>
          <InterviewHorizon interview={first} headingLevel={2} />
          <div className="mt-12 grid gap-10 lg:grid-cols-[26rem_minmax(0,1fr)] lg:gap-16">
            <div className="order-2 lg:order-1">
              <Brief interview={first} />
            </div>
            <div className="order-1 lg:order-2">
              <PracticeStack interview={first} />
            </div>
          </div>
        </>
      )}
      {all.upcoming.filter((item) => item.id !== first?.id).length > 0 && (
        <section className="mt-12">
          <h2 className="mb-4 text-[0.9375rem] font-semibold text-ink-3">{t("interviews.coming")}</h2>
          <div className="space-y-3">
            {all.upcoming
              .filter((item) => item.id !== first?.id)
              .map((item) => (
                <InterviewRow key={item.id} item={item} />
              ))}
          </div>
        </section>
      )}
      {all.past.length > 0 && (
        <section className="mt-12">
          <h2 className="mb-4 text-[0.9375rem] font-semibold text-ink-3">{t("interviews.past")}</h2>
          <div className="space-y-3">
            {all.past.map((item) => (
              <InterviewRow key={item.id} item={item} past />
            ))}
          </div>
        </section>
      )}
    </>
  );
}

function InterviewRow({ item, past }: { item: Interview; past?: boolean }) {
  const i18n = useI18n();
  const { t, locale } = i18n;
  const update = useUpdateInterview(item.id);
  const outcomes = ["waiting", "next_round", "offer", "rejected"] as const;
  return (
    <article className="relative flex flex-col gap-4 rounded-card bg-surface p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
      <div className="min-w-0">
        <p className="text-sm text-ink-3">
          {formatDay(item.startsAt, locale)} <span className="font-semibold text-apricot-deep">{formatTime(item.startsAt, locale)}</span>
        </p>
        <h3 className="mt-1 font-semibold">
          <Link className="after:absolute after:inset-0" to="/interviews/$interviewId" params={{ interviewId: item.id }}>
            {item.company ? `${item.company} · ` : ""}
            {item.title}
          </Link>
        </h3>
      </div>
      <div className="relative z-10">
        <p className="text-sm text-ink-3">
          {item.status === "cancelled"
            ? t("interviews.status.cancelled")
            : item.outcome
              ? t(`interviews.outcome.${item.outcome}`)
              : t("interviews.outcome.waiting")}
        </p>
        {past && item.status === "scheduled" && (
          <div className="mt-2 flex flex-wrap gap-1">
            <span className="w-full text-sm font-semibold">{t("interviews.howWent")}</span>
            {outcomes.map((outcome) => (
              <button
                key={outcome}
                type="button"
                disabled={update.isPending}
                className="min-h-11 rounded-full bg-canvas px-3 text-xs font-semibold"
                onClick={() => update.mutate({ status: "done", outcome })}
              >
                {t(`interviews.outcome.${outcome}`)}
              </button>
            ))}
          </div>
        )}
        {update.error && (
          <p role="alert" className="text-sm text-danger">
            {errorMessage(i18n, update.error)}
          </p>
        )}
      </div>
    </article>
  );
}
