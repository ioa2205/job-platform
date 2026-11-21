import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, Navigate } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";
import { Button } from "@/components/Button";
import { buttonClass } from "@/components/buttonStyles";
import { Icon } from "@/components/Icon";
import { QueryState, Skeleton } from "@/components/States";
import { rowName } from "@/features/employer/added";
import {
  change,
  dayKeys,
  greetingLine,
  headline,
  lineText,
  teamTotal,
  todayQueryOptions,
  WEEK_NUMBERS,
  type CardKind,
  type Today,
} from "@/features/employer/day";
import { CloseDialog } from "@/features/employer/PostingEditor";
import { postingQueryOptions, usePostingAction } from "@/features/employer/postings";
import type { CompanySummary } from "@/features/employer/types";
import { useWorkspace } from "@/features/employer/workspace";
import { useI18n, type Translator } from "@/i18n";
import { announce } from "@/lib/announce";
import { cn } from "@/lib/cn";
import { formatDay, formatTime } from "@/lib/dates";
import { errorMessage } from "@/lib/errorMessage";
import { useDocumentTitle } from "@/lib/useDocumentTitle";

/**
 * Overview (HIRING_PLAN.md H8, like Today in D09): the greeting with the date and the assistant's line, then what
 * needs the member now as cards — the line's card first, so the first card is always the most useful thing to do —
 * then live vacancies, this week against last on the dark horizon band, and the team's week. A company that never
 * published sees its setup steps first. Reads `/today` only; nothing here calls a model.
 */
export const Route = createFileRoute("/employer/")({ component: Overview });

const nameOf = (i18n: Translator, fullName: string | null) => fullName || i18n.t("employer.day.cards.unnamed");

function Card({ title, first, children, action }: { title: string; first: boolean; children: ReactNode; action?: ReactNode }) {
  return (
    <article className={cn("flex min-w-0 flex-col rounded-card bg-surface p-6 sm:p-7", first && "shadow-menu")}>
      <h3 className="flex items-center gap-2.5 text-[0.9375rem] font-semibold text-ink-3">
        {/* Apricot marks the card that needs attention first. */}
        {first && <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-apricot" />}
        {title}
      </h3>
      <div className="mt-3 min-w-0 flex-1">{children}</div>
      {action && <div className="mt-5 flex flex-wrap gap-2">{action}</div>}
    </article>
  );
}

function Rows({ children }: { children: ReactNode }) {
  return <ul className="divide-y divide-ink/8">{children}</ul>;
}

function PersonLink({ submissionId, children }: { submissionId: string; children: ReactNode }) {
  return (
    <Link
      to="/employer/applicants/$submissionId"
      params={{ submissionId }}
      className="font-semibold wrap-anywhere hover:underline focus-visible:underline"
    >
      {children}
    </Link>
  );
}

function ReviewNewCard({ data, first }: { data: Today; first: boolean }) {
  const i18n = useI18n();
  const { t } = i18n;
  const n = data.newApplicants;
  const label = t("employer.day.cards.review_new.action", { count: n.count });
  return (
    <Card
      title={t("employer.day.cards.review_new.title")}
      first={first}
      action={
        <>
          {n.reviewPostingId ? (
            <Link to="/employer/vacancies/$postingId/review" params={{ postingId: n.reviewPostingId }} className={buttonClass()}>
              {label}
            </Link>
          ) : (
            <Link to="/employer/applicants" search={{ stage: "new" }} className={buttonClass()}>
              {label}
            </Link>
          )}
          <Link to="/employer/applicants" search={{ stage: "new" }} className={buttonClass({ variant: "quiet" })}>
            {t("employer.day.cards.review_new.all")}
          </Link>
        </>
      }
    >
      {n.best > 0 && (
        <p className="mb-2 flex items-center gap-2 text-[0.9375rem] font-semibold">
          <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-lime" />
          {t("employer.day.cards.review_new.best", { count: n.best })}
        </p>
      )}
      <Rows>
        {n.first.map((row) => (
          <li key={row.id} className="py-2.5">
            <PersonLink submissionId={row.id}>{rowName(row, i18n)}</PersonLink>
            <p className="text-sm wrap-break-word text-ink-3">
              {row.title} · {t("employer.applicants.applied", { day: formatDay(row.deliveredAt, i18n.locale) })}
            </p>
          </li>
        ))}
      </Rows>
    </Card>
  );
}

function WaitingCard({ data, first }: { data: Today; first: boolean }) {
  const { t } = useI18n();
  const w = data.waiting;
  return (
    <Card
      title={t("employer.day.cards.waiting.title")}
      first={first}
      action={
        <Link to="/employer/applicants" search={{ stage: "new", sort: "oldest" }} className={buttonClass()}>
          {t("employer.day.cards.waiting.action", { count: w.count })}
        </Link>
      }
    >
      {w.oldest && (
        <p className="text-[0.9375rem] text-ink-2">
          {w.oldest.fullName
            ? t("employer.day.cards.waiting.oldest", { name: w.oldest.fullName, count: w.oldest.days })
            : t("employer.day.cards.waiting.oldestPlain", { count: w.oldest.days })}{" "}
          <span className="text-ink-3">{w.oldest.title}</span>
        </p>
      )}
    </Card>
  );
}

function InterviewsCard({ data, first }: { data: Today; first: boolean }) {
  const i18n = useI18n();
  const { t, locale } = i18n;
  return (
    <Card
      title={t("employer.day.cards.interviews.title")}
      first={first}
      action={
        <Link to="/employer/interviews" className={buttonClass({ variant: "quiet" })}>
          {t("employer.day.cards.interviews.all")}
          <Icon name="arrowRight" aria-hidden="true" />
        </Link>
      }
    >
      <Rows>
        {data.interviews.map((i) => (
          <li key={i.inviteId} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
            <p className="min-w-0 flex-1">
              <span className="block font-semibold tabular-nums">
                {t(`today.day.${i.day}`)} · {formatTime(i.startsAt, locale)}
              </span>
              <span className="block text-sm wrap-break-word text-ink-3">
                <PersonLink submissionId={i.submissionId}>{nameOf(i18n, i.fullName)}</PersonLink> · {i.title}
                {i.format === "in_person" && ` · ${i.location || t("employer.day.cards.interviews.inPerson")}`}
                {i.format === "phone" && ` · ${t("employer.day.cards.interviews.phone")}`}
              </span>
            </p>
            {i.format === "online" && i.meetingUrl ? (
              <a href={i.meetingUrl} target="_blank" rel="noopener noreferrer" className={buttonClass({ size: "sm" })}>
                {t("employer.day.cards.interviews.join")}
                <Icon name="external" size={14} aria-hidden="true" />
              </a>
            ) : (
              <Link
                to="/employer/applicants/$submissionId"
                params={{ submissionId: i.submissionId }}
                className={buttonClass({ variant: "secondary", size: "sm" }) + " bg-canvas"}
              >
                {t("employer.day.cards.interviews.open")}
              </Link>
            )}
          </li>
        ))}
      </Rows>
    </Card>
  );
}

function FeedbackCard({ data, first }: { data: Today; first: boolean }) {
  const i18n = useI18n();
  const { t, locale } = i18n;
  return (
    <Card title={t("employer.day.cards.feedback.title")} first={first}>
      <p className="text-[0.9375rem] text-ink-2">{t("employer.day.cards.feedback.lead", { count: data.feedback.count })}</p>
      <Rows>
        {data.feedback.items.map((f) => (
          <li key={f.inviteId} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
            <p className="min-w-0 flex-1 text-sm text-ink-3">
              <PersonLink submissionId={f.submissionId}>{nameOf(i18n, f.fullName)}</PersonLink> · {f.title} ·{" "}
              {formatDay(f.startsAt, locale)}
            </p>
            <Link
              to="/employer/applicants/$submissionId"
              params={{ submissionId: f.submissionId }}
              className={buttonClass({ variant: "secondary", size: "sm" }) + " bg-canvas"}
            >
              {t("employer.day.cards.feedback.action")}
            </Link>
          </li>
        ))}
      </Rows>
    </Card>
  );
}

function OffersCard({ data, first }: { data: Today; first: boolean }) {
  const i18n = useI18n();
  const { t } = i18n;
  const o = data.offers;
  return (
    <Card title={t("employer.day.cards.offers.title")} first={first}>
      {o.waiting > 0 && <p className="text-[0.9375rem] text-ink-2">{t("employer.day.cards.offers.waiting", { count: o.waiting })}</p>}
      <Rows>
        {o.answered.map((a) => (
          <li key={a.offerId} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
            <p className="min-w-0 flex-1 text-sm text-ink-3">
              <PersonLink submissionId={a.submissionId}>{nameOf(i18n, a.fullName)}</PersonLink> · {a.title}
            </p>
            <span
              className={cn(
                "rounded-full px-3 py-1 text-[0.8125rem] font-semibold",
                a.status === "accepted" ? "bg-lime-soft text-lime-ink" : "bg-apricot-soft text-apricot-ink",
              )}
            >
              {t(`employer.day.cards.offers.${a.status}`)}
            </span>
          </li>
        ))}
      </Rows>
    </Card>
  );
}

function ClosingRow({ company, row }: { company: CompanySummary; row: Today["closingSoon"][number] }) {
  const i18n = useI18n();
  const { t, locale } = i18n;
  const client = useQueryClient();
  const action = usePostingAction(company.id);
  const [closing, setClosing] = useState(false);
  const posting = useQuery({ ...postingQueryOptions(company.id, row.postingId), enabled: closing });
  const title = row.title || t("employer.vacancies.untitled");
  const refresh = () => client.invalidateQueries({ queryKey: dayKeys.today(company.id) });
  return (
    <li className="py-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <p className="min-w-0 flex-1">
          <Link
            to="/employer/vacancies/$postingId"
            params={{ postingId: row.postingId }}
            className="font-semibold wrap-anywhere hover:underline"
          >
            {title}
          </Link>
          <span className="block text-sm text-ink-3">
            {t("employer.day.cards.closing.closes", { day: formatDay(row.expiresAt, locale) })}
            {row.waiting > 0 && (
              <span className="text-apricot-deep"> · {t("employer.day.cards.closing.waiting", { count: row.waiting })}</span>
            )}
          </span>
        </p>
        {!company.suspended && (
          <div className="flex gap-2">
            <Button
              size="sm"
              busy={action.isPending}
              onClick={() =>
                action.mutate(
                  { postingId: row.postingId, action: "extend" },
                  {
                    onSuccess: () => {
                      announce(t("employer.day.cards.closing.extended", { title }));
                      void refresh();
                    },
                  },
                )
              }
            >
              {t("employer.day.cards.closing.extend")}
            </Button>
            <Button size="sm" variant="secondary" className="bg-canvas" onClick={() => setClosing(true)} aria-expanded={closing}>
              {t("employer.day.cards.closing.close")}
            </Button>
          </div>
        )}
      </div>
      {action.error && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {errorMessage(i18n, action.error)}
        </p>
      )}
      {closing && (
        <div className="mt-4">
          <QueryState query={posting} loading={<Skeleton className="h-40" />}>
            {(p) => (
              <CloseDialog
                posting={p}
                onClose={() => setClosing(false)}
                onDone={(result) => {
                  announce(
                    result.told
                      ? t("employer.answering.close.told", { count: result.told })
                      : t("employer.day.cards.closing.closed", { title }),
                  );
                  setClosing(false);
                }}
              />
            )}
          </QueryState>
        </div>
      )}
    </li>
  );
}

function ClosingCard({ company, data, first }: { company: CompanySummary; data: Today; first: boolean }) {
  const { t } = useI18n();
  return (
    <Card title={t("employer.day.cards.closing.title")} first={first}>
      <Rows>
        {data.closingSoon.map((row) => (
          <ClosingRow key={row.postingId} company={company} row={row} />
        ))}
      </Rows>
    </Card>
  );
}

function DraftsCard({ data, first }: { data: Today; first: boolean }) {
  const { t, locale } = useI18n();
  return (
    <Card title={t("employer.day.cards.drafts.title")} first={first}>
      <Rows>
        {data.drafts.items.map((d) => (
          <li key={d.postingId} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
            <p className="min-w-0 flex-1">
              <span className="block font-semibold wrap-anywhere">{d.title || t("employer.vacancies.untitled")}</span>
              <span className="block text-sm text-ink-3">
                {t("employer.day.cards.drafts.edited", { day: formatDay(d.updatedAt, locale) })}
              </span>
            </p>
            <Link
              to="/employer/vacancies/$postingId/edit"
              params={{ postingId: d.postingId }}
              className={buttonClass({ variant: "secondary", size: "sm" }) + " bg-canvas"}
            >
              {t("employer.day.cards.drafts.finish")}
            </Link>
          </li>
        ))}
      </Rows>
    </Card>
  );
}

function NeedsCard({ kind, company, data, first }: { kind: CardKind; company: CompanySummary; data: Today; first: boolean }) {
  switch (kind) {
    case "review_new":
      return <ReviewNewCard data={data} first={first} />;
    case "waiting":
      return <WaitingCard data={data} first={first} />;
    case "interviews":
      return <InterviewsCard data={data} first={first} />;
    case "feedback":
      return <FeedbackCard data={data} first={first} />;
    case "offers":
      return <OffersCard data={data} first={first} />;
    case "closing":
      return <ClosingCard company={company} data={data} first={first} />;
    case "drafts":
      return <DraftsCard data={data} first={first} />;
  }
}

function Setup({ company, data }: { company: CompanySummary; data: Today }) {
  const { t } = useI18n();
  const s = data.setup;
  const verified = s.verification === "verified";
  const asked = s.verification === "pending" || s.verificationAsked;
  const canAsk = company.role === "owner" && !company.suspended && !verified && !asked;
  const steps = [
    { key: "company", done: true, text: t("employer.day.setup.company"), action: null },
    {
      key: "verify",
      done: verified,
      text: verified ? t("employer.day.setup.verified") : asked ? t("employer.day.setup.verifyPending") : t("employer.day.setup.verify"),
      action: canAsk ? (
        <Link to="/employer/welcome" className={buttonClass({ variant: "secondary", size: "sm" }) + " bg-canvas"}>
          {t("employer.day.setup.verifyAction")}
        </Link>
      ) : null,
    },
    {
      key: "vacancy",
      done: false,
      text: t("employer.day.setup.vacancy"),
      action: company.suspended ? null : (
        <Link to="/employer/vacancies/new" search={{ setup: true }} className={buttonClass({ size: "sm" })}>
          {t("employer.day.setup.vacancyAction")}
        </Link>
      ),
    },
  ];
  return (
    <section aria-labelledby="setup-title" className="mt-10 rounded-card bg-surface p-6 sm:p-7">
      <h2 id="setup-title" className="text-[0.9375rem] font-semibold text-ink-3">
        {t("employer.day.setup.title")}
      </h2>
      <ol className="mt-3 divide-y divide-ink/8">
        {steps.map((step, index) => (
          <li key={step.key} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
            <span
              aria-hidden="true"
              className={cn(
                "grid size-7 shrink-0 place-items-center rounded-full text-sm font-semibold",
                step.done ? "bg-lime text-ink" : "bg-ink/8 text-ink-2",
              )}
            >
              {step.done ? <Icon name="check" size={14} /> : index + 1}
            </span>
            <p className={cn("min-w-0 flex-1 font-semibold wrap-break-word", step.done && "text-ink-3")}>{step.text}</p>
            {step.action}
          </li>
        ))}
      </ol>
    </section>
  );
}

function Vacancies({ data }: { data: Today }) {
  const { t } = useI18n();
  if (data.vacancies.length === 0) return null;
  return (
    <section aria-labelledby="live-title" className="mt-12">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="live-title" className="text-xl font-semibold">
          {t("employer.day.vacancies.title")}
        </h2>
        <Link to="/employer/vacancies" className="inline-flex min-h-11 items-center gap-2 font-semibold text-ink-2 hover:text-ink">
          {t("employer.day.vacancies.all")}
          <Icon name="arrowRight" aria-hidden="true" />
        </Link>
      </div>
      <ul className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {data.vacancies.map((v) => (
          <li key={v.postingId}>
            <Link
              to="/employer/vacancies/$postingId"
              params={{ postingId: v.postingId }}
              className="block h-full rounded-card bg-surface p-5 transition-colors hover:bg-lime-soft/60 focus-visible:bg-lime-soft/60"
            >
              <span className="block font-semibold wrap-anywhere">{v.title || t("employer.vacancies.untitled")}</span>
              <span className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-sm text-ink-3">
                <span>{t("employer.day.vacancies.applicants", { count: v.applicants })}</span>
                {v.new > 0 && <span>{t("employer.day.vacancies.new", { count: v.new })}</span>}
                {v.waiting > 0 && <span className="text-apricot-deep">{t("employer.day.vacancies.waiting", { count: v.waiting })}</span>}
                {v.daysLeft !== null && <span>{t("employer.day.vacancies.daysLeft", { count: v.daysLeft })}</span>}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function HorizonBand({ data }: { data: Today }) {
  const { t, formatNumber, locale } = useI18n();
  const next = data.nextInterview;
  const arrows = { up: "↑", down: "↓", same: "=" } as const;
  return (
    <section className="on-night mt-12 grid gap-10 rounded-horizon bg-night px-6 py-9 text-on-night sm:px-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] lg:gap-14 lg:px-14 lg:py-12">
      <div className="self-center">
        <h2 className="text-[0.9375rem] text-on-night-2">{t("employer.overview.nextInterview")}</h2>
        {next ? (
          <Link
            to="/employer/applicants/$submissionId"
            params={{ submissionId: next.submissionId }}
            className="mt-3 block rounded-panel focus-visible:shadow-[0_0_0_3px_var(--d09-lime)]"
          >
            <span className="block font-display text-[2rem] leading-tight text-apricot">
              {t("employer.invites.next", { day: formatDay(next.startsAt, locale), time: formatTime(next.startsAt, locale) })}
            </span>
            <span className="mt-1 block wrap-break-word text-on-night-2">
              {next.fullName ? t("employer.invites.nextWith", { name: next.fullName }) : t("employer.invites.nextSomeone")}
            </span>
          </Link>
        ) : (
          <p className="mt-3 text-lg font-semibold text-on-night-2">{t("employer.overview.noInterview")}</p>
        )}
      </div>
      <div>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-[0.9375rem] text-on-night-2">
            {t("employer.day.week.title")} <span className="text-on-night-3">· {t("employer.day.week.hint")}</span>
          </h2>
          <Link
            to="/employer/reports/$week"
            params={{ week: "latest" }}
            className="inline-flex min-h-11 items-center gap-2 font-semibold text-on-night hover:text-lime"
          >
            {t("employer.day.week.report")}
            <Icon name="arrowRight" aria-hidden="true" />
          </Link>
        </div>
        <dl className="mt-5 grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-4">
          {WEEK_NUMBERS.map((key) => {
            const now = data.week.current[key];
            const before = data.week.previous[key];
            const moved = change(now, before);
            return (
              <div key={key} className="min-w-0">
                <dt className="text-sm text-on-night-2">{t(`employer.day.week.${key}`)}</dt>
                <dd className="font-display text-[2.5rem] leading-tight tabular-nums">{formatNumber(now)}</dd>
                <dd className="text-sm text-on-night-3">
                  {moved && moved !== "same" && <span aria-hidden="true">{arrows[moved]} </span>}
                  {t("employer.day.week.before", { value: formatNumber(before) })}
                </dd>
              </div>
            );
          })}
        </dl>
      </div>
    </section>
  );
}

function Team({ data }: { data: Today }) {
  const { t, formatNumber } = useI18n();
  if (!data.team) return null;
  const columns = ["shortlisted", "rejected", "invited", "offered"] as const;
  return (
    <section aria-labelledby="team-title" className="mt-12">
      <h2 id="team-title" className="text-xl font-semibold">
        {t("employer.day.team.title")}
      </h2>
      <ul className="mt-3 divide-y divide-ink/8 rounded-card bg-surface px-5 sm:px-7">
        {data.team.map((m) => (
          <li key={m.userId} className="grid gap-3 py-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] sm:items-center">
            <p className="min-w-0">
              <span className={cn("block font-semibold wrap-anywhere", teamTotal(m) === 0 && "text-ink-3")}>
                {m.name || t("employer.day.team.unnamed")}
              </span>
              <span className="block text-sm text-ink-3">{t(`employer.roles.${m.role}`)}</span>
            </p>
            <dl className="grid grid-cols-4 gap-2">
              {columns.map((key) => (
                <div key={key} className="min-w-0">
                  <dt className="truncate text-[0.8125rem] text-ink-3">{t(`employer.day.team.${key}`)}</dt>
                  <dd className="text-lg font-semibold tabular-nums">{formatNumber(m[key])}</dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Day({ company, data }: { company: CompanySummary; data: Today }) {
  const i18n = useI18n();
  const { t } = i18n;
  const line = headline(data);
  const setupFirst = data.setup.firstVacancy;
  return (
    <>
      <p className="text-[0.9375rem] font-semibold text-ink-3">{greetingLine(i18n, new Date())}</p>
      <h1 className="mt-3 max-w-4xl font-display text-display-md font-medium wrap-anywhere lg:text-display-lg">{lineText(i18n, line)}</h1>
      <p className="mt-6 flex max-w-2xl gap-3 text-lg leading-relaxed text-ink-2">
        <span aria-hidden="true" className="mt-2.5 size-2 shrink-0 rounded-full bg-lime" />
        {t(`employer.day.note.${line.code}`)}
      </p>
      {!company.suspended && !setupFirst && (
        <div className="mt-8 flex flex-wrap gap-3">
          <Link to="/employer/vacancies/new" className={buttonClass({ variant: "secondary", size: "lg" }) + " whitespace-normal"}>
            {t("employer.vacancies.post")}
          </Link>
          <Link to="/employer/company" className={buttonClass({ variant: "quiet", size: "lg" }) + " whitespace-normal"}>
            {t("employer.overview.profile")}
          </Link>
        </div>
      )}
      {setupFirst && <Setup company={company} data={data} />}
      {data.cards.length > 0 && (
        <section aria-labelledby="needs-title" className="mt-12">
          <h2 id="needs-title" className="text-xl font-semibold">
            {t("employer.day.needsYou")}
          </h2>
          <div className="mt-3 grid gap-4 md:grid-cols-2">
            {data.cards.map((kind, index) => (
              <NeedsCard key={kind} kind={kind} company={company} data={data} first={index === 0} />
            ))}
          </div>
        </section>
      )}
      {setupFirst && !company.suspended && (
        <p className="mt-6">
          <Link to="/employer/company" className="inline-flex min-h-11 items-center gap-2 font-semibold text-ink-2 hover:text-ink">
            {t("employer.overview.profile")}
            <Icon name="arrowRight" aria-hidden="true" />
          </Link>
        </p>
      )}
      <Vacancies data={data} />
      {!setupFirst && <HorizonBand data={data} />}
      <Team data={data} />
    </>
  );
}

function Overview() {
  const { t } = useI18n();
  const { selected } = useWorkspace();
  useDocumentTitle(t("employer.nav.overview"));
  const interviewer = selected?.role === "interviewer";
  const today = useQuery({ ...todayQueryOptions(selected?.id ?? ""), enabled: !!selected && !interviewer });
  if (!selected) return null;
  // H12: an interviewer's day starts with the applicants given to them.
  if (interviewer) return <Navigate to="/employer/applicants" replace />;
  return (
    <div className="pt-2 lg:pt-6">
      <QueryState query={today} loading={<Skeleton className="h-96" />}>
        {(data) => <Day company={selected} data={data} />}
      </QueryState>
    </div>
  );
}
