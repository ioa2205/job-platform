import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { isApiError } from "@/api/errors";
import type { VacancyDetail, VacancyView } from "@/api/types";
import { Button } from "@/components/Button";
import { buttonClass } from "@/components/buttonStyles";
import { CompanyTile } from "@/components/CompanyTile";
import { Icon } from "@/components/Icon";
import { EmptyState, QueryState, Skeleton } from "@/components/States";
import { ApplyFlow } from "@/features/jobs/ApplyFlow";
import { AssessmentView } from "@/features/jobs/Assessment";
import { CompanyCard } from "@/features/jobs/CompanyCard";
import { useApplicationsList } from "@/features/applications/queries";
import { formatSalary, noteText, requiredLanguage, salaryBasis, warningFlags, workFormat, workSchedule } from "@/features/jobs/format";
import { NoteList } from "@/features/jobs/NoteList";
import { QuestionList } from "@/features/screening/QuestionList";
import { useDecision, vacancyQueryOptions } from "@/features/jobs/queries";
import {
  hasActiveJobSearch,
  readLastJobSearch,
  validateJobSearch,
  validateOptionalJobSearch,
  type JobSearch,
} from "@/features/jobs/search";
import { ReportVacancy } from "@/features/jobs/ReportVacancy";
import { SkipMenu } from "@/features/jobs/SkipMenu";
import { TranslationNote } from "@/features/jobs/TranslationNote";
import { useTranslatedVacancy } from "@/features/jobs/translation";
import { useI18n } from "@/i18n";
import { formatAgo, formatDate, formatDay } from "@/lib/dates";
import { errorMessage } from "@/lib/errorMessage";
import { useDocumentTitle } from "@/lib/useDocumentTitle";
import { useNow } from "@/lib/useNow";

export const Route = createFileRoute("/_app/jobs_/$vacancyId")({
  validateSearch: validateOptionalJobSearch,
  component: Page,
});
function Page() {
  const { t } = useI18n();
  const { vacancyId } = Route.useParams();
  const routeSearch = Route.useSearch();
  const backSearch: JobSearch = hasActiveJobSearch(routeSearch)
    ? validateJobSearch({ ...readLastJobSearch(), ...routeSearch })
    : readLastJobSearch();
  const query = useQuery(vacancyQueryOptions(vacancyId));
  useDocumentTitle(query.data?.vacancy.title ?? t("nav.jobs"));
  return (
    <>
      <Link to="/jobs" search={backSearch} className="mb-6 inline-flex min-h-11 items-center gap-2 font-semibold text-ink-2">
        <Icon name="arrowLeft" />
        {t("jobs.all")}
      </Link>
      {isApiError(query.error) && query.error.status === 404 ? (
        <EmptyState
          title={t("jobs.notFound")}
          action={
            <Link to="/jobs" search={backSearch} className={buttonClass()}>
              {t("jobs.all")}
            </Link>
          }
        />
      ) : (
        <QueryState
          query={query}
          loading={
            <div className="grid gap-8 lg:grid-cols-2">
              <Skeleton className="h-80" />
              <Skeleton className="h-[32rem]" />
            </div>
          }
        >
          {(data) => <Detail key={data.vacancy.id} data={data} backSearch={backSearch} />}
        </QueryState>
      )}
    </>
  );
}

function Detail({ data: { vacancy, match }, backSearch }: { data: VacancyView; backSearch: JobSearch }) {
  // HIRING_PLAN.md H10: an employer's vacancy in the reader's language, with "Show original".
  const { shown: v, translation, original, toggle } = useTranslatedVacancy(vacancy);
  const i18n = useI18n();
  const { t, locale } = i18n;
  const salary = formatSalary(v, i18n);
  const now = useNow(60_000);
  return (
    <div className="grid min-w-0 items-start gap-8 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] lg:gap-x-12 xl:gap-x-16">
      <header className="min-w-0 lg:col-start-1 lg:row-start-1">
        <div className="flex items-center gap-3">
          <CompanyTile company={v.company} title={v.title} />
          <div>
            <p className="font-semibold">{v.company ?? t("onboarding.done.noCompany")}</p>
            <p className="mt-1 text-ink-3">{v.locationText || v.city}</p>
          </div>
        </div>
        <h1 className="mt-6 font-display text-display-md font-medium wrap-break-word lg:text-display-lg">{v.title}</h1>
        <TranslationNote translation={translation} original={original} onToggle={toggle} className="mt-2" />
        <div className="mt-5 flex flex-wrap items-baseline gap-x-3 gap-y-2">
          {salary && <p className="font-display text-display-sm font-medium tabular-nums">{salary.amount}</p>}
          <p className={salary ? "text-ink-3" : "text-apricot-ink"}>{salaryBasis(v, t)}</p>
        </div>
        <div className="mt-6 flex flex-wrap gap-2">
          {[
            v.locationText || v.city,
            workFormat(v.workFormat, t),
            workSchedule(v.schedule, t),
            v.experienceYearsMin !== null && t("jobs.years", { n: v.experienceYearsMin }),
          ]
            .filter(Boolean)
            .map((value, index) => (
              <span key={index} className="rounded-full bg-surface px-4 py-3 text-sm font-medium">
                {value}
              </span>
            ))}
          {v.deadline && (
            <span className="rounded-full bg-apricot-soft px-4 py-3 text-sm font-medium text-apricot-ink">
              {t("jobs.deadline", { day: formatDay(v.deadline, locale) })}
            </span>
          )}
        </div>
        {v.status !== "active" && (
          <div className="mt-6 rounded-panel bg-apricot-soft p-5 text-apricot-ink">
            <p className="font-semibold">{t(v.status === "expired" ? "jobs.expired" : "jobs.removed")}</p>
            <p className="mt-1 text-sm">{t("jobs.records")}</p>
          </div>
        )}
      </header>
      <MyRead vacancy={v} match={match} backSearch={backSearch} />
      <div className="min-w-0 space-y-5 lg:col-start-1 lg:row-start-2">
        <Post key={v.id} vacancy={v} now={now} />
        {/* HIRING_PLAN.md H9: the employer's screening questions, answered in Review and send. */}
        <QuestionList
          questions={v.questions}
          title={t("screening.list.title")}
          lead={t("screening.list.lead")}
          className="rounded-card bg-surface p-6 sm:p-8"
        />
        {v.companyCard && <CompanyCard card={v.companyCard} />}
        <p className="text-sm text-ink-3">
          {t("candidate.collected")}: {formatDate(v.lastSeenAt, locale, { dateStyle: "medium", timeStyle: "short" })}.{" "}
          {t("candidate.availability")}
        </p>
        {(v.skills.length > 0 ||
          v.languagesRequired.length > 0 ||
          v.experienceYearsMin !== null ||
          (!v.description && v.requirements.length + v.responsibilities.length + v.benefits.length > 0)) && (
          <section className="rounded-card bg-surface p-6 sm:p-8">
            <h2 className="text-lg font-semibold">{t("jobs.askFor")}</h2>
            {v.skills.length > 0 && (
              <ul className="mt-4 flex flex-wrap gap-2">
                {v.skills.map((skill, index) => (
                  <li key={index} className="rounded-full bg-canvas px-4 py-2 text-sm">
                    {skill}
                  </li>
                ))}
              </ul>
            )}
            {v.languagesRequired.length > 0 && (
              <p className="mt-4 text-ink-2">
                {t("jobs.languages", { languages: v.languagesRequired.map((language) => requiredLanguage(language, i18n)).join(", ") })}
              </p>
            )}
            {v.experienceYearsMin !== null && <p className="mt-3 text-ink-2">{t("jobs.experience", { n: v.experienceYearsMin })}</p>}
            {!v.description &&
              (["requirements", "responsibilities", "benefits"] as const).map(
                (key) =>
                  v[key].length > 0 && (
                    <div key={key} className="mt-5">
                      <h3 className="font-semibold">{t(`jobs.${key}`)}</h3>
                      <ul className="mt-2 list-disc space-y-2 pl-5 text-ink-2">
                        {v[key].map((value, index) => (
                          <li key={index}>{value}</li>
                        ))}
                      </ul>
                    </div>
                  ),
              )}
          </section>
        )}
      </div>
    </div>
  );
}

function MyRead({ vacancy, match, backSearch }: VacancyView & { backSearch: JobSearch }) {
  const i18n = useI18n();
  const { t } = i18n;
  const navigate = useNavigate();
  const decision = useDecision(match.id, vacancy.id);
  const existingApplicationId = useApplicationsList().data?.items.find((item) => item.vacancy.id === vacancy.id)?.id;
  const flags = warningFlags(vacancy.flags);
  return (
    <aside className="on-night min-w-0 rounded-horizon bg-night p-6 text-on-night sm:p-8 lg:sticky lg:top-8 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:p-10">
      <h2 className="text-[0.9375rem] font-medium text-on-night-3">{t("jobs.myRead")}</h2>
      {!match.assessment && (
        <>
          <p className="mt-4 font-display text-display-sm font-medium">
            {t(`jobs.level.${match.level}`)}
            {match.level !== "low" && (
              <span
                aria-hidden="true"
                className={`ml-3 inline-block size-3 rounded-full ${match.level === "possible" ? "bg-apricot" : "bg-lime"}`}
              />
            )}
          </p>
          <p className="mt-3 text-on-night-2">{t(`jobs.levelBody.${match.level}`)}</p>
        </>
      )}
      {!match.assessment && match.excludedBy && (
        <p className="mt-5 text-apricot">{t("jobs.excluded", { reason: noteText(i18n, match.excludedBy, "excluded") })}</p>
      )}
      <div className="mt-8">
        {match.assessment ? (
          <AssessmentView assessment={match.assessment} details night />
        ) : (
          <NoteList night reasons={match.reasons} gaps={match.gaps} unknowns={match.unknowns} />
        )}
      </div>
      <div className="mt-7 flex items-start gap-3 rounded-panel bg-night-raised p-5">
        <Icon name="shield" size={22} className={`mt-0.5 shrink-0 ${flags.length ? "text-apricot" : "text-lime"}`} />
        <div className="text-[0.9375rem] text-on-night-2">
          <p>{t(flags.length ? "jobs.careful" : "jobs.noWarnings")}</p>
          {flags.length > 0 && (
            <ul className="mt-2 space-y-2">
              {flags.map((flag, index) => (
                <li key={index} className="text-apricot">
                  {i18n.tCode("flags", flag.code) ?? t("flags.fallback")}
                </li>
              ))}
            </ul>
          )}
          <ReportVacancy vacancyId={vacancy.id} night />
        </div>
      </div>
      <div className="mt-8">
        <ApplyFlow vacancy={vacancy} match={match} disabled={decision.isPending} existingApplicationId={existingApplicationId}>
          {(starting) =>
            (match.decision !== "apply" || vacancy.status !== "active") && (
              <>
                <Button
                  variant="night"
                  busy={decision.isPending || starting}
                  aria-pressed={match.decision === "save"}
                  onClick={() => decision.mutate({ decision: match.decision === "save" ? "none" : "save" })}
                >
                  {t(match.decision === "save" ? "jobs.saved" : "jobs.save")}
                </Button>
                <SkipMenu
                  busy={decision.isPending || starting}
                  onSkip={(reason) =>
                    decision.mutate({ decision: "skip", reason }, { onSuccess: () => void navigate({ to: "/jobs", search: backSearch }) })
                  }
                >
                  <Button variant="night" className="bg-transparent!" busy={decision.isPending || starting}>
                    {t("jobs.skip")}
                  </Button>
                </SkipMenu>
              </>
            )
          }
        </ApplyFlow>
        {decision.error && (
          <p role="alert" className="mt-4 text-apricot">
            {errorMessage(i18n, decision.error)}
          </p>
        )}
      </div>
    </aside>
  );
}

function Post({ vacancy: v, now }: { vacancy: VacancyDetail; now: number }) {
  const { t, tCode, locale } = useI18n();
  const [expanded, setExpanded] = useState(false);
  const first = v.sources[0];
  const original = v.sources.find((source) => source.url && /^https?:\/\//.test(source.url));
  const kindName = first ? (tCode("jobs.source", first.kind) ?? t("jobs.source.fallback")) : t("jobs.post");
  return (
    <section className="rounded-card bg-surface p-6 sm:p-8">
      <div className="mb-5 flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-canvas">
          <Icon
            name={
              first?.kind === "telegram_channel"
                ? "telegram"
                : first?.kind === "hh" || first?.kind === "employer"
                  ? "briefcase"
                  : "document"
            }
            size={20}
          />
        </span>
        <div className="min-w-0">
          <h2 className="font-semibold wrap-break-word">{first?.kind === "manual" ? kindName : first?.sourceTitle || kindName}</h2>
          {v.employer?.verified && (
            <p className="mt-1 inline-flex items-center gap-1 rounded-full bg-lime-soft px-2 py-0.5 text-xs font-medium text-lime-ink">
              <Icon name="check" size={14} />
              {t("jobs.verifiedEmployer")}
            </p>
          )}
          {first && (
            <p className="mt-1 text-sm text-ink-3">
              {[
                kindName,
                first.postedAt && formatAgo(first.postedAt, now, locale),
                v.sources.length > 1 &&
                  t("jobs.alsoOn", {
                    sources: v.sources
                      .slice(1)
                      .map((s) =>
                        s.kind === "manual"
                          ? t("jobs.source.manual")
                          : s.sourceTitle || tCode("jobs.source", s.kind) || t("jobs.source.fallback"),
                      )
                      .join(", "),
                  }),
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          )}
        </div>
      </div>
      <p
        className={`text-[0.9375rem] leading-relaxed wrap-break-word whitespace-pre-line ${v.description.length > 1200 && !expanded ? "line-clamp-[14]" : ""}`}
      >
        {v.description}
      </p>
      {v.description.length > 1200 && (
        <Button variant="quiet" aria-expanded={expanded} onClick={() => setExpanded(!expanded)} className="mt-3 px-0 whitespace-normal">
          {t(expanded ? "jobs.lessPost" : "jobs.wholePost")}
        </Button>
      )}
      {original?.url && (
        <a
          href={original.url}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-4 inline-flex min-h-11 items-center gap-2 font-semibold"
        >
          {t("jobs.original")}
          <Icon name="external" />
        </a>
      )}
    </section>
  );
}
