import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { Button } from "@/components/Button";
import { buttonClass } from "@/components/buttonStyles";
import { Icon } from "@/components/Icon";
import { EmptyState, QueryState, Skeleton } from "@/components/States";
import { StackedBars } from "@/features/admin/components";
import { ApplicantList, ExampleRow } from "@/features/employer/ApplicantList";
import { readView, VIEW_KEY, type VacancyView } from "@/features/employer/answering";
import { AddApplicants } from "@/features/employer/AddApplicants";
import { Board } from "@/features/employer/Board";
import { CloseDialog } from "@/features/employer/PostingEditor";
import { shownStatus, statusLine, statusTone } from "@/features/employer/posting-status";
import { postingPageQueryOptions, usePostingAction, usePublishPosting, type PostingPage } from "@/features/employer/postings";
import { DiagnosticCards, PastApplicants, ReachLine } from "@/features/employer/ReachPanels";
import { SharePosting } from "@/features/employer/SharePosting";
import { csvPath, listSearch, type ListState } from "@/features/employer/submissions";
import { isApartStep, isCurrentStep, percentOf, pipeline, seriesPoints } from "@/features/employer/vacancy-page";
import { useWorkspace } from "@/features/employer/workspace";
import { suggestionText } from "@/features/employer/writing";
import { DownloadLink } from "@/features/telegram/DownloadLink";
import type { CompanySummary } from "@/features/employer/types";
import { useI18n } from "@/i18n";
import { announce } from "@/lib/announce";
import { cn } from "@/lib/cn";
import { errorMessage } from "@/lib/errorMessage";
import { readStored, writeStored } from "@/lib/storage";
import { useDocumentTitle } from "@/lib/useDocumentTitle";
import { useMediaQuery } from "@/lib/useMediaQuery";
import { VacancyActivity, VacancyTeam } from "@/features/employer/TeamPanels";
import { isTeam, useMembers } from "@/features/employer/teamwork";

/**
 * The vacancy page (HIRING_PLAN.md H1): where the vacancy stands, its actions, how it's going (four numbers, the
 * answer time and 30 days of opens and applications), the pipeline strip and its applicants. Numbers the data cannot
 * support are words instead ("Under 10", "Too few yet").
 */
export const Route = createFileRoute("/employer/vacancies/$postingId/")({
  validateSearch: (search: Record<string, unknown>): Partial<ListState> => listSearch(search),
  component: VacancyPage,
});

type Data = PostingPage;

function Header({ data, company, onClosing }: { data: Data; company: CompanySummary; onClosing: (button: HTMLButtonElement) => void }) {
  const i18n = useI18n();
  const { t } = i18n;
  const p = data.posting;
  const action = usePostingAction(company.id);
  const publish = usePublishPosting(company.id, p.id);
  const status = shownStatus(p);
  const writable = !company.suspended;
  const open = p.status === "published" || p.status === "paused" || p.status === "pending_review";
  const run = (kind: "pause" | "extend") =>
    action.mutate({ postingId: p.id, action: kind }, { onSuccess: () => announce(t(`employer.vacancy.done.${kind}`)) });
  const error = action.error ?? publish.error;
  return (
    <header>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="font-display text-display-sm font-medium wrap-break-word sm:text-display-md">
            {p.content.title || t("employer.vacancies.untitled")}
          </h1>
          <p className="mt-3 flex flex-wrap items-center gap-3">
            <span className={cn("rounded-full px-3 py-1 text-sm font-semibold", statusTone[status])}>
              {t(`employer.vacancies.status.${status}`)}
            </span>
            <span className="text-[0.9375rem] text-ink-2">{statusLine(p, i18n)}</span>
          </p>
        </div>
      </div>
      {writable && (
        <div className="mt-6 flex flex-wrap gap-2">
          <Link to="/employer/vacancies/$postingId/edit" params={{ postingId: p.id }} className={buttonClass({ variant: "secondary" })}>
            <Icon name="edit" size={18} aria-hidden="true" />
            {t("employer.vacancy.edit")}
          </Link>
          {p.status === "published" && status === "published" && (
            <Button variant="secondary" busy={action.isPending} onClick={() => run("pause")}>
              {t("employer.vacancies.actions.pause")}
            </Button>
          )}
          {p.status === "paused" && (
            <Button
              variant="secondary"
              busy={publish.isPending}
              onClick={() => publish.mutate("resume", { onSuccess: () => announce(t("employer.vacancy.done.resume")) })}
            >
              {t("employer.vacancies.actions.resume")}
            </Button>
          )}
          {/* H6: CVs that reached the employer elsewhere join this vacancy's applicants. */}
          {(p.status === "published" || p.status === "paused") && p.vacancyId && <AddApplicants companyId={company.id} postingId={p.id} />}
          {p.canExtend && (
            <Button variant="secondary" busy={action.isPending} onClick={() => run("extend")}>
              {t("employer.vacancies.actions.extend")}
            </Button>
          )}
          {status === "published" && p.vacancyId && (
            <a href="#share" className={buttonClass({ variant: "secondary" })}>
              <Icon name="telegram" size={18} aria-hidden="true" />
              {t("employer.vacancy.share")}
            </a>
          )}
          {open && (
            <Button variant="quiet" className="text-danger" onClick={(e) => onClosing(e.currentTarget)}>
              {t("employer.vacancies.actions.close")}
            </Button>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="mt-3 text-[0.9375rem] text-danger">
          {errorMessage(i18n, error)}
        </p>
      )}
    </header>
  );
}

function Figure({ label, value, words }: { label: string; value: number | null; words?: string }) {
  const { formatNumber } = useI18n();
  return (
    <div className="min-w-0 rounded-tile bg-canvas p-4">
      <dt className="text-sm text-ink-2">{label}</dt>
      <dd className={cn("mt-1 font-display leading-tight tabular-nums", value === null ? "text-lg text-ink-2" : "text-[2rem]")}>
        {value === null ? words : formatNumber(value)}
      </dd>
    </div>
  );
}

function HowItsGoing({ data }: { data: Data }) {
  const i18n = useI18n();
  const { t, locale } = i18n;
  const c = data.counts;
  return (
    <section aria-labelledby="how-title" className="rounded-card bg-surface p-5 sm:p-7">
      <h2 id="how-title" className="text-lg font-semibold">
        {t("employer.vacancy.how")}
      </h2>
      <dl className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Figure label={t("employer.vacancy.numbers.suggestedTo")} value={c.suggestedTo} words={t("employer.vacancy.under10")} />
        <Figure label={t("employer.vacancy.numbers.openedBy")} value={c.openedBy} />
        <Figure label={t("employer.vacancy.numbers.applied")} value={c.applicants} />
        <div className="min-w-0 rounded-tile bg-canvas p-4">
          <dt className="text-sm text-ink-2">{t("employer.vacancy.numbers.answered")}</dt>
          <dd
            className={cn("mt-1 font-display leading-tight tabular-nums", c.answeredShare === null ? "text-lg text-ink-2" : "text-[2rem]")}
          >
            {c.answeredShare === null
              ? t("employer.vacancy.tooFew")
              : t("employer.vacancy.percent", { percent: i18n.formatNumber(percentOf(c.answeredShare)) })}
          </dd>
        </div>
      </dl>
      {c.medianAnswerDays !== null && (
        <p className="mt-4 flex items-center gap-2 text-[0.9375rem] font-semibold">
          <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-lime" />
          {c.medianAnswerDays === 0 ? t("employer.vacancy.answerSameDay") : t("employer.vacancy.answerDays", { count: c.medianAnswerDays })}
        </p>
      )}
      <p className="mt-3 text-sm text-ink-3">{t("employer.vacancy.numbersNote")}</p>
      <h3 className="mt-6 text-[0.9375rem] font-semibold">{t("employer.vacancy.chart")}</h3>
      <div className="mt-3">
        <StackedBars
          title={t("employer.vacancy.chart")}
          points={seriesPoints(data.series, locale)}
          segments={[
            { key: "opens", label: t("employer.vacancy.chartOpens"), fillClass: "fill-ink-4", dotClass: "bg-ink-4" },
            { key: "applied", label: t("employer.vacancy.chartApplied"), fillClass: "fill-lime-deep", dotClass: "bg-lime-deep" },
          ]}
        />
      </div>
    </section>
  );
}

function Pipeline({ data, state, onPick }: { data: Data; state: ListState; onPick: (next: ListState) => void }) {
  const { t, formatNumber } = useI18n();
  const steps = pipeline(data.counts);
  return (
    <nav aria-label={t("employer.vacancy.pipeline.label")} className="max-w-full [scrollbar-width:none] overflow-x-auto pb-2">
      <ol className="flex gap-2">
        {steps.map((step, index) => {
          const current = isCurrentStep(step, state);
          return (
            <li key={step.key} className="flex shrink-0 items-center gap-2">
              {index > 0 && !isApartStep(step) && <Icon name="chevronRight" size={16} aria-hidden="true" className="text-ink-4" />}
              {/* Not a fit and Vacancy closed stand apart from the steps forward. */}
              {isApartStep(step) && <span aria-hidden="true" className="w-3" />}
              <button
                type="button"
                aria-pressed={current}
                onClick={() => onPick(current ? { stage: "all", sort: state.sort, page: 1 } : { ...step.state, sort: state.sort, page: 1 })}
                className={cn(
                  "flex min-h-11 cursor-pointer flex-col items-start rounded-tile px-4 py-2 text-left",
                  current ? "bg-ink text-white" : "bg-surface hover:bg-lime-soft/40",
                )}
              >
                <span className={cn("font-display text-xl leading-tight tabular-nums", current ? "text-lime" : "")}>
                  {formatNumber(step.count)}
                </span>
                <span className={cn("text-sm", current ? "text-white" : "text-ink-2")}>{t(`employer.vacancy.pipeline.${step.key}`)}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/** What happens next, when there is nobody to look at yet. */
function NextStep({ data }: { data: Data }) {
  const { t } = useI18n();
  const p = data.posting;
  const status = shownStatus(p);
  if (status === "draft")
    return (
      <EmptyState
        title={t("employer.vacancy.empty.draftTitle")}
        body={t("employer.vacancy.empty.draftBody")}
        action={
          <Link to="/employer/vacancies/$postingId/edit" params={{ postingId: p.id }} className={buttonClass()}>
            {t("employer.vacancy.empty.draftAction")}
          </Link>
        }
      />
    );
  if (status === "rejected")
    return (
      <EmptyState
        title={t("employer.vacancy.empty.refusedTitle")}
        body={t("employer.vacancy.empty.refusedBody")}
        action={
          <Link to="/employer/vacancies/$postingId/edit" params={{ postingId: p.id }} className={buttonClass()}>
            {t("employer.vacancy.edit")}
          </Link>
        }
      />
    );
  if (status === "pending_review")
    return <EmptyState title={t("employer.vacancy.empty.checkingTitle")} body={t("employer.vacancy.empty.checkingBody")} />;
  if (status === "closed")
    return (
      <EmptyState
        title={t("employer.vacancy.empty.closedTitle")}
        body={t("employer.vacancy.empty.closedBody", { hired: data.counts.byStage.hired ?? 0, applicants: data.counts.applicants })}
      />
    );
  return <EmptyState title={t("employer.vacancy.empty.liveTitle")} body={t("employer.vacancy.empty.liveBody")} />;
}

function Checks({ data }: { data: Data }) {
  const i18n = useI18n();
  const { t } = i18n;
  const items = data.posting.assist.check?.suggestions ?? [];
  if (!items.length || data.posting.status === "closed") return null;
  return (
    <section aria-labelledby="checks-title" className="rounded-card bg-apricot-soft p-5 sm:p-7">
      <h2 id="checks-title" className="font-semibold">
        {t("employer.vacancy.checks")}
      </h2>
      <ul className="mt-3 space-y-2 text-[0.9375rem] text-apricot-ink">
        {items.slice(0, 5).map((s) => (
          <li key={s.id} className="flex gap-2">
            <span aria-hidden="true" className="mt-2 size-1.5 shrink-0 rounded-full bg-apricot" />
            <span className="min-w-0 wrap-break-word">{suggestionText(i18n, s)}</span>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-sm">
        <Link
          to="/employer/vacancies/$postingId/edit"
          params={{ postingId: data.posting.id }}
          className="font-semibold underline underline-offset-4"
        >
          {t("employer.vacancy.checksBody")}
        </Link>
      </p>
    </section>
  );
}

function Body({ data, company }: { data: Data; company: CompanySummary }) {
  const { t } = useI18n();
  const navigate = useNavigate({ from: "/employer/vacancies/$postingId/" });
  const state = listSearch(Route.useSearch());
  const members = useMembers(company.id);
  const [closing, setClosing] = useState(false);
  const closer = useRef<HTMLButtonElement | null>(null);
  // H4: the board is a desktop view (1024 px and wider); phones keep the list.
  const wide = useMediaQuery("(min-width: 64rem)");
  const [chosenView, setChosenView] = useState<VacancyView>(() => readView(readStored(VIEW_KEY)));
  const view: VacancyView = wide ? chosenView : "list";
  const chooseView = (next: VacancyView) => {
    setChosenView(next);
    writeStored(VIEW_KEY, next);
  };
  const waitingNew = (data.counts.byStage.new ?? 0) + (data.counts.byStage.viewed ?? 0);
  const p = data.posting;
  const status = shownStatus(p);
  const everPublished = !!p.vacancyId;
  const nobody = data.counts.applicants === 0 && !data.counts.byStage.withdrawn;
  const endClosing = () => {
    setClosing(false);
    closer.current?.focus();
  };
  return (
    <>
      <Header
        data={data}
        company={company}
        onClosing={(button) => {
          closer.current = button;
          setClosing(true);
        }}
      />
      {closing && (
        <div className="mt-6 max-w-xl">
          <CloseDialog
            posting={p}
            onClose={endClosing}
            onDone={(result) => {
              announce(result.told ? t("employer.answering.close.told", { count: result.told }) : t("employer.vacancy.done.close"));
              setClosing(false);
            }}
          />
        </div>
      )}
      <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] lg:gap-8">
        <div className="min-w-0 space-y-8">
          {everPublished && <HowItsGoing data={data} />}
          <section aria-labelledby="applicants-title">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <h2 id="applicants-title" className="text-lg font-semibold">
                {t("employer.vacancy.applicants")}
              </h2>
              {everPublished && !nobody && (
                <DownloadLink href={csvPath(company.id, p.id)} className={buttonClass({ variant: "secondary" })}>
                  <Icon name="download" size={18} aria-hidden="true" />
                  {t("employer.applicants.csv")}
                </DownloadLink>
              )}
            </div>
            {nobody ? (
              <div className="mt-4">
                <NextStep data={data} />
                {/* H3: what each applicant will look like, marked as an example. */}
                <ExampleRow />
              </div>
            ) : (
              <div className="mt-4 space-y-5">
                {(waitingNew > 0 || wide) && (
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    {waitingNew > 0 && !company.suspended ? (
                      <Link
                        to="/employer/vacancies/$postingId/review"
                        params={{ postingId: p.id }}
                        className={buttonClass({ variant: "primary" })}
                      >
                        {t("employer.answering.review.start")}
                        <span className="tabular-nums">· {waitingNew}</span>
                      </Link>
                    ) : (
                      <span />
                    )}
                    {wide && <ViewSwitch view={view} onChange={chooseView} />}
                  </div>
                )}
                {view === "board" ? (
                  <Board
                    companyId={company.id}
                    postingId={p.id}
                    counts={data.counts}
                    readOnly={company.suspended}
                    onShowList={(next) => {
                      chooseView("list");
                      void navigate({ search: next, replace: true });
                    }}
                  />
                ) : (
                  <>
                    <Pipeline data={data} state={state} onPick={(next) => void navigate({ search: next, replace: true })} />
                    <ApplicantList
                      companyId={company.id}
                      postingId={p.id}
                      state={state}
                      writable={!company.suspended}
                      questions={p.content.questions}
                      showAssigned={isTeam(members.data)}
                      onChange={(next) => void navigate({ search: next, replace: true })}
                    />
                  </>
                )}
              </div>
            )}
          </section>
          {/* H10: people who applied here before for a similar vacancy. */}
          {status === "published" && p.vacancyId && !company.suspended && <PastApplicants company={company} posting={p} />}
        </div>
        <aside className="min-w-0 space-y-4 lg:sticky lg:top-24 lg:self-start">
          {/* H10: who it reaches, and up to two things that may help while it is live. */}
          {status !== "closed" && status !== "rejected" && <ReachLine companyId={company.id} posting={p} />}
          {status === "published" && <DiagnosticCards data={data} writable={!company.suspended} />}
          {status === "published" && p.vacancyId && (
            <div id="share" className="scroll-mt-24 space-y-2">
              <SharePosting
                companyId={company.id}
                postingId={p.id}
                vacancyId={p.vacancyId}
                title={p.content.title ?? ""}
                writable={!company.suspended}
              />
              <LinkOpens count={data.counts.linkOpens} />
            </div>
          )}
          {status !== "published" && everPublished && data.counts.linkOpens > 0 && <LinkOpens count={data.counts.linkOpens} />}
          {/* H12: who hears about this vacancy, and what the team did on it. */}
          <VacancyTeam
            key={`team-${p.id}-${p.ownerUserId ?? ""}-${p.team.join(",")}`}
            companyId={company.id}
            postingId={p.id}
            ownerUserId={p.ownerUserId}
            team={p.team}
            canEdit={!company.suspended}
          />
          <Checks data={data} />
          <VacancyActivity companyId={company.id} postingId={p.id} />
        </aside>
      </div>
    </>
  );
}

/** List or Board (desktop only), as two pressed buttons in one group. */
function ViewSwitch({ view, onChange }: { view: VacancyView; onChange: (view: VacancyView) => void }) {
  const { t } = useI18n();
  return (
    <div role="group" aria-label={t("employer.answering.board.view")} className="inline-flex rounded-full bg-surface p-1">
      {(["list", "board"] as const).map((option) => (
        <button
          key={option}
          type="button"
          aria-pressed={view === option}
          onClick={() => onChange(option)}
          className={cn(
            "min-h-11 rounded-full px-4 text-[0.9375rem] font-semibold transition-colors",
            view === option ? "bg-ink text-canvas" : "text-ink-2 hover:text-ink",
          )}
        >
          {t(`employer.answering.board.${option}`)}
        </button>
      ))}
    </div>
  );
}

function LinkOpens({ count }: { count: number }) {
  const { t } = useI18n();
  return <p className="px-1 text-sm text-ink-2">{count ? t("employer.vacancy.linkOpens", { count }) : t("employer.vacancy.linkNone")}</p>;
}

function VacancyPage() {
  const { t } = useI18n();
  const { postingId } = Route.useParams();
  const { selected } = useWorkspace();
  const page = useQuery({ ...postingPageQueryOptions(selected?.id ?? "", postingId), enabled: !!selected });
  useDocumentTitle(page.data?.posting.content.title || t("employer.vacancies.untitled"));
  if (!selected) return null;
  return (
    <div className="pt-2 lg:pt-6">
      <Link
        to="/employer/vacancies"
        className="inline-flex min-h-11 items-center gap-2 text-[0.9375rem] font-semibold text-ink-2 hover:text-ink"
      >
        <Icon name="arrowLeft" />
        {t("employer.vacancies.title")}
      </Link>
      <div className="mt-2">
        <QueryState query={page} loading={<Skeleton className="mt-6 h-[32rem]" />}>
          {(data) => <Body key={data.posting.id} data={data} company={selected} />}
        </QueryState>
      </div>
    </div>
  );
}
