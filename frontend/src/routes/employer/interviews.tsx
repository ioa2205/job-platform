import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useId } from "react";
import { EmptyState, QueryState, Skeleton } from "@/components/States";
import { buttonClass } from "@/components/buttonStyles";
import { calendarFileUrl, calendarGroups, calendarOptions, type CalendarItem } from "@/features/employer/interviewing";
import { postingsQueryOptions } from "@/features/employer/postings";
import { useWorkspace } from "@/features/employer/workspace";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/cn";
import { formatDay, formatTime } from "@/lib/dates";
import { useNow } from "@/lib/useNow";
import { useDocumentTitle } from "@/lib/useDocumentTitle";

type Search = { postingId?: string };

/** Interviews (HIRING_PLAN.md H7 frontend 2): the team's agreed interviews and waiting invitations, by day. */
export const Route = createFileRoute("/employer/interviews")({
  validateSearch: (search: Record<string, unknown>): Search =>
    typeof search.postingId === "string" && /^[0-9a-f-]{36}$/i.test(search.postingId) ? { postingId: search.postingId } : {},
  component: InterviewsPage,
});

function InterviewRow({ item, companyId }: { item: CalendarItem; companyId: string }) {
  const { t, locale } = useI18n();
  const { invite } = item;
  const waiting = invite.status === "proposed";
  const times = waiting ? invite.slots.map((s) => s.startsAt) : [invite.startsAt];
  const link = invite.format === "online" && invite.meetingUrl?.startsWith("https://") ? invite.meetingUrl : null;
  return (
    <li className="rounded-card bg-surface p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-lg font-semibold wrap-break-word">{item.fullName ?? t("employer.interviewing.page.unnamed")}</p>
          <p className="mt-0.5 text-[0.9375rem] wrap-break-word text-ink-2">{item.title}</p>
        </div>
        <Link
          to="/employer/applicants/$submissionId"
          params={{ submissionId: item.submissionId }}
          className={cn(buttonClass({ variant: "secondary" }), "bg-canvas")}
        >
          {t("employer.interviewing.page.open")}
        </Link>
      </div>
      <ul className="mt-3 space-y-1">
        {times.map((at) => (
          <li key={at} className="font-semibold tabular-nums">
            {t("employer.invites.when", {
              day: formatDay(at, locale),
              time: formatTime(at, locale),
              format: t(`interviews.format.${invite.format}`),
            })}
          </li>
        ))}
      </ul>
      <p className={cn("mt-2 inline-flex items-center gap-2 text-[0.9375rem]", waiting ? "text-apricot-ink" : "text-ink-2")}>
        <span aria-hidden="true" className={cn("size-1.5 shrink-0 rounded-full", waiting ? "bg-apricot" : "bg-lime-deep")} />
        {waiting
          ? t("employer.interviewing.page.waiting", { count: invite.slots.length })
          : invite.kind === "scheduled"
            ? t("employer.interviewing.page.scheduled")
            : t("employer.interviewing.page.agreed")}
      </p>
      {invite.format === "in_person" && invite.location && (
        <p className="mt-2 text-[0.9375rem] wrap-break-word text-ink-2">{invite.location}</p>
      )}
      {(link || invite.status === "accepted") && (
        <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1">
          {link && (
            <a
              href={link}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center font-semibold underline decoration-lime underline-offset-4 hover:decoration-ink"
            >
              {t("employer.interviewing.page.join")}
            </a>
          )}
          {invite.status === "accepted" && (
            <a
              href={calendarFileUrl(companyId, invite.id)}
              download
              className="inline-flex min-h-11 items-center font-semibold underline decoration-lime underline-offset-4 hover:decoration-ink"
            >
              {t("employer.interviewing.page.calendar")}
            </a>
          )}
        </div>
      )}
    </li>
  );
}

function VacancyFilter({
  companyId,
  value,
  onChange,
}: {
  companyId: string;
  value: string | null;
  onChange: (postingId: string | null) => void;
}) {
  const { t } = useI18n();
  const postings = useQuery(postingsQueryOptions(companyId));
  const id = useId();
  const items = (postings.data ?? []).filter((p) => p.status !== "draft");
  return (
    <div className="max-w-sm">
      <label htmlFor={id} className="text-[0.9375rem] font-semibold">
        {t("employer.interviewing.page.vacancy")}
      </label>
      <select
        id={id}
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value || null)}
        className="mt-2 min-h-11 w-full max-w-full cursor-pointer rounded-full bg-surface px-4 text-[0.9375rem] font-semibold text-ink"
      >
        <option value="">{t("employer.interviewing.page.allVacancies")}</option>
        {items.map((p) => (
          <option key={p.id} value={p.id}>
            {p.content.title ?? t("employer.vacancies.untitled")}
          </option>
        ))}
      </select>
    </div>
  );
}

function InterviewsPage() {
  const { t } = useI18n();
  const { selected } = useWorkspace();
  const { postingId = null } = Route.useSearch();
  const navigate = useNavigate({ from: "/employer/interviews" });
  useDocumentTitle(t("employer.interviewing.page.title"));
  const query = useQuery({ ...calendarOptions(selected?.id ?? "", postingId), enabled: !!selected });
  const now = useNow(60_000);
  if (!selected) return null;
  return (
    <div className="pt-2 lg:pt-6">
      <h1 className="font-display text-display-md font-medium lg:text-display-lg">{t("employer.interviewing.page.title")}</h1>
      <p className="mt-4 max-w-2xl text-lg text-ink-2">{t("employer.interviewing.page.lead")}</p>
      {/* H12: interviewers see only their interviews and no vacancy list. */}
      {selected.role !== "interviewer" && (
        <div className="mt-6">
          <VacancyFilter
            companyId={selected.id}
            value={postingId}
            onChange={(next) => void navigate({ search: next ? { postingId: next } : {}, replace: true })}
          />
        </div>
      )}
      <div className="mt-8">
        <QueryState
          query={query}
          loading={
            <div className="space-y-4" aria-busy="true">
              <Skeleton className="h-7 w-40" />
              <Skeleton className="h-36 w-full rounded-card" />
              <Skeleton className="h-36 w-full rounded-card" />
            </div>
          }
          isEmpty={(items) => items.length === 0}
          empty={<EmptyState title={t("employer.interviewing.page.empty")} />}
        >
          {(items) => {
            const groups = calendarGroups(items, now);
            return (
              <div className="space-y-10">
                {(["today", "week", "later"] as const).map((key) =>
                  groups[key].length ? (
                    <section key={key} aria-labelledby={`interviews-${key}`}>
                      <h2 id={`interviews-${key}`} className="text-xl font-semibold">
                        {t(`employer.interviewing.page.${key}`)}
                        <span className="ml-2 text-ink-3 tabular-nums">{groups[key].length}</span>
                      </h2>
                      <ul className="mt-4 space-y-4">
                        {groups[key].map((item) => (
                          <InterviewRow key={item.invite.id} item={item} companyId={selected.id} />
                        ))}
                      </ul>
                    </section>
                  ) : null,
                )}
              </div>
            );
          }}
        </QueryState>
      </div>
    </div>
  );
}
