import { Link } from "@tanstack/react-router";
import type { FeedItem } from "@/api/types";
import { Button } from "@/components/Button";
import { buttonClass } from "@/components/buttonStyles";
import { CompanyTile } from "@/components/CompanyTile";
import { Icon } from "@/components/Icon";
import { useI18n } from "@/i18n";
import { formatAgo } from "@/lib/dates";
import { errorMessage } from "@/lib/errorMessage";
import { formatSalary, placeLine, warningFlags, type FeedTab } from "./format";
import { NoteList } from "./NoteList";
import { useDecision } from "./queries";
import { cleanJobSearch, hasSearchFilterParams, saveLastJobSearch, type JobSearch } from "./search";
import { SkipMenu } from "./SkipMenu";
import { AssessmentView } from "./Assessment";

export function JobCard({
  item: { match, vacancy },
  tab,
  search,
  now,
  preparedApplicationId,
}: {
  item: FeedItem;
  tab: FeedTab;
  search?: JobSearch;
  now: number;
  preparedApplicationId?: string;
}) {
  const detailSearch = search && hasSearchFilterParams(search) ? cleanJobSearch(search) : undefined;
  const rememberSearch = () => {
    if (search) saveLastJobSearch(search);
  };
  const i18n = useI18n();
  const { t, locale } = i18n;
  const decision = useDecision(match.id, vacancy.id);
  const salary = formatSalary(vacancy, i18n);
  const flag = warningFlags(vacancy.flags)[0];
  const name = [vacancy.title, vacancy.company && t("jobs.at", { company: vacancy.company })].filter(Boolean).join(" ");
  return (
    <article aria-busy={decision.isPending || undefined} className="relative rounded-card bg-surface p-5 sm:p-7">
      <div className="flex flex-wrap items-start gap-3 sm:gap-4">
        <CompanyTile company={vacancy.company} title={vacancy.title} />
        <div className="min-w-0 flex-1 basis-48">
          <h3 className="text-lg leading-snug font-semibold">
            <Link
              to="/jobs/$vacancyId"
              params={{ vacancyId: vacancy.id }}
              search={detailSearch}
              onClick={rememberSearch}
              className="rounded after:absolute after:inset-0 after:rounded-card"
            >
              {vacancy.title}
              {vacancy.company && <span className="font-normal text-ink-2"> {t("jobs.at", { company: vacancy.company })}</span>}
            </Link>
          </h3>
          <p className="mt-1 text-[0.9375rem] text-ink-3">
            {[placeLine(vacancy, t), formatAgo(vacancy.firstSeenAt, now, locale)].filter(Boolean).join(" · ")}
          </p>
        </div>
        <div className="w-full pl-14 sm:w-auto sm:pl-0 sm:text-right">
          <p className={salary ? "font-semibold tabular-nums" : "text-ink-3"}>{salary?.amount ?? t("money.notStated")}</p>
          {salary?.period && <p className="text-sm text-ink-3">{salary.period}</p>}
        </div>
      </div>
      <div className="mt-5 flex flex-wrap items-end gap-5 sm:pl-15">
        <div className="min-w-0 flex-1 basis-64">
          {match.assessment ? (
            <AssessmentView assessment={match.assessment} />
          ) : (
            <NoteList
              compact
              reasons={match.reasons.slice(0, 1)}
              gaps={match.gaps.slice(0, 1)}
              unknowns={match.gaps.length ? [] : match.unknowns.slice(0, 1)}
            />
          )}
          {flag && (
            <p className={`mt-2 text-sm ${flag.severity === "danger" ? "text-danger" : "text-apricot-ink"}`}>
              {i18n.tCode("flags", flag.code) ?? t("flags.fallback")}
            </p>
          )}
        </div>
        <div className="relative z-10 flex flex-wrap items-center gap-2">
          {(tab === "new" || tab === "explore") && (
            <>
              <button
                type="button"
                className="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full bg-canvas disabled:cursor-progress disabled:opacity-50"
                disabled={decision.isPending}
                aria-busy={decision.isPending || undefined}
                aria-label={t("jobs.saveLabel", { job: name })}
                onClick={() => decision.mutate({ decision: "save" })}
              >
                <Icon name="bookmark" />
              </button>
              <SkipMenu busy={decision.isPending} onSkip={(reason) => decision.mutate({ decision: "skip", reason })}>
                <button
                  type="button"
                  className="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full bg-canvas disabled:cursor-progress disabled:opacity-50"
                  disabled={decision.isPending}
                  aria-busy={decision.isPending || undefined}
                  aria-label={t("jobs.skipLabel", { job: name })}
                >
                  <Icon name="close" />
                </button>
              </SkipMenu>
            </>
          )}
          {tab === "saved" && (
            <Button
              variant="quiet"
              busy={decision.isPending}
              className="whitespace-normal"
              onClick={() => decision.mutate({ decision: "none" })}
            >
              {t("jobs.removeSaved")}
            </Button>
          )}
          {tab === "skipped" && (
            <>
              {match.skipReason && (
                <span className="text-sm text-ink-3">
                  {i18n.tCode("jobs.skipReasons", match.skipReason === "other" ? "misc" : match.skipReason) ?? t("jobs.skipReasons.misc")}
                </span>
              )}
              <Button variant="secondary" busy={decision.isPending} onClick={() => decision.mutate({ decision: "none" })}>
                {t("jobs.undoSkip")}
              </Button>
            </>
          )}
          {tab === "applied" && match.decidedAt && (
            <span className="text-sm text-ink-3">{t("jobs.appliedAgo", { ago: formatAgo(match.decidedAt, now, locale) })}</span>
          )}
          {preparedApplicationId ? (
            <Link to="/applications/$applicationId" params={{ applicationId: preparedApplicationId }} className={buttonClass()}>
              {t("jobs.review")}
            </Link>
          ) : (
            tab !== "skipped" && (
              <Link
                to="/jobs/$vacancyId"
                params={{ vacancyId: vacancy.id }}
                search={detailSearch}
                onClick={rememberSearch}
                className={buttonClass()}
              >
                {t(tab === "applied" ? "jobs.open" : "jobs.review")}
              </Link>
            )
          )}
        </div>
      </div>
      {decision.error && (
        <p role="alert" className="relative z-10 mt-3 text-sm text-danger">
          {errorMessage(i18n, decision.error)}
        </p>
      )}
    </article>
  );
}
