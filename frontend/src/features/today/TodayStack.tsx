import { useEffect, useRef } from "react";
import { haptic } from "@/features/telegram/haptics";
import { Link } from "@tanstack/react-router";
import { AlertDialog } from "radix-ui";
import { useState } from "react";
import { Button } from "@/components/Button";
import { buttonClass } from "@/components/buttonStyles";
import { CompanyTile } from "@/components/CompanyTile";
import { Icon } from "@/components/Icon";
import { formatSalary, noteText, placeLine } from "@/features/jobs/format";
import { useDecision, useWithdrawApplication } from "@/features/jobs/queries";
import { SkipMenu } from "@/features/jobs/SkipMenu";
import { AssessmentView } from "@/features/jobs/Assessment";
import { useI18n } from "@/i18n";
import { announce } from "@/lib/announce";
import { errorMessage } from "@/lib/errorMessage";
import type { TodayItem } from "./today";

export function TodayStack({ items }: { items: TodayItem[] }) {
  const i18n = useI18n();
  const { t } = i18n;
  const [front, ...rest] = items;
  const previous = useRef(front?.vacancy.id);
  useEffect(() => {
    if (previous.current && front && previous.current !== front.vacancy.id) haptic("selection");
    previous.current = front?.vacancy.id;
  }, [front]);
  if (!front) return null;
  const salary = formatSalary(front.vacancy, i18n);
  const language = front.kind === "prepared" ? (i18n.tCode("languages", front.language) ?? t("languages.fallback")) : "";
  return (
    <div className="relative mx-auto w-full max-w-[32rem] min-w-0 pt-16">
      {rest
        .slice(0, 2)
        .reverse()
        .map((item, index, back) => (
          <div
            key={item.vacancy.id}
            aria-hidden="true"
            className={`absolute inset-x-0 top-16 bottom-0 origin-top truncate rounded-card px-6 py-3 text-sm font-medium ${index === back.length - 1 ? "[transform:translateY(-2rem)_scale(.94)_rotate(-1.4deg)] bg-lime text-ink" : "[transform:translateY(-4rem)_scale(.88)_rotate(2deg)] bg-night-card text-lime"}`}
          >
            {[item.vacancy.company, item.vacancy.title].filter(Boolean).join(" · ")}
          </div>
        ))}
      <article
        key={front.vacancy.id}
        className="relative flex min-h-[20rem] animate-rise flex-col rounded-card bg-surface p-6 shadow-card sm:p-8 lg:min-h-[26rem]"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex min-w-0 items-center gap-3">
            <CompanyTile company={front.vacancy.company} title={front.vacancy.title} />
            <p className="font-semibold wrap-break-word">{front.vacancy.company ?? t("onboarding.done.noCompany")}</p>
          </div>
          <p className="shrink-0 text-sm text-ink-3 tabular-nums">{t("onboarding.done.of", { n: 1, total: items.length })}</p>
        </div>
        <h2 className="mt-6 font-display text-[1.75rem] leading-tight font-medium wrap-break-word">{front.vacancy.title}</h2>
        <p className="mt-3 text-[0.9375rem] text-ink-2">
          {salary && (
            <>
              <strong className="font-semibold text-ink tabular-nums">{salary.amount}</strong> {salary.period}
            </>
          )}
          {salary && placeLine(front.vacancy, t) && " · "}
          {placeLine(front.vacancy, t)}
          {!salary && <span className="block text-ink-3">{t("money.notStated")}</span>}
        </p>
        {front.assessment ? (
          <AssessmentView assessment={front.assessment} />
        ) : (
          front.reasons[0] && <p className="mt-6 leading-relaxed">{noteText(i18n, front.reasons[0], "reason")}</p>
        )}
        <div className="mt-auto pt-6">
          {front.kind === "prepared" && (
            <p className="mb-5 flex items-start gap-2.5 text-sm text-ink-2">
              <span aria-hidden="true" className="flex size-6 shrink-0 items-center justify-center rounded-full bg-lime text-ink">
                <Icon name="check" size={12} />
              </span>
              {front.answers ? t("today.stack.ready", { language, count: front.answers }) : t("today.stack.readyNoAnswers", { language })}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            {front.kind === "prepared" ? (
              <Link
                to="/applications/$applicationId"
                params={{ applicationId: front.applicationId }}
                search={{ from: "today" }}
                className={`${buttonClass()} h-auto min-h-11 py-3 whitespace-normal`}
              >
                {t("today.stack.review")} <Icon name="arrowRight" className="shrink-0 text-lime" />
              </Link>
            ) : (
              <Link
                to="/jobs/$vacancyId"
                params={{ vacancyId: front.vacancy.id }}
                className={`${buttonClass()} h-auto min-h-11 py-3 whitespace-normal`}
              >
                {t("today.stack.seeWhy")} <Icon name="arrowRight" className="shrink-0 text-lime" />
              </Link>
            )}
            {front.kind === "prepared" ? <Withdraw id={front.applicationId} /> : <SkipMatch item={front} />}
          </div>
        </div>
      </article>
      {rest.length > 0 && (
        <ul className="sr-only">
          {rest.map((item) => (
            <li key={item.vacancy.id}>{t("today.stack.next", { title: item.vacancy.title })}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

function SkipMatch({ item }: { item: Extract<TodayItem, { kind: "match" }> }) {
  const i18n = useI18n();
  const decision = useDecision(item.matchId, item.vacancy.id);
  return (
    <>
      <SkipMenu busy={decision.isPending} onSkip={(reason) => decision.mutate({ decision: "skip", reason })}>
        <Button variant="quiet" busy={decision.isPending}>
          {i18n.t("jobs.skip")}
        </Button>
      </SkipMenu>
      {decision.error && (
        <p role="alert" className="w-full text-sm text-danger">
          {errorMessage(i18n, decision.error)}
        </p>
      )}
    </>
  );
}
function Withdraw({ id }: { id: string }) {
  const i18n = useI18n();
  const { t } = i18n;
  const withdraw = useWithdrawApplication(id);
  const [open, setOpen] = useState(false);
  return (
    <AlertDialog.Root open={open} onOpenChange={setOpen}>
      <AlertDialog.Trigger asChild>
        <Button variant="quiet">{t("jobs.skip")}</Button>
      </AlertDialog.Trigger>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="fixed inset-0 z-40 bg-ink/50" />
        <AlertDialog.Content className="fixed top-1/2 left-1/2 z-50 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-card bg-surface p-7 text-ink shadow-menu">
          <AlertDialog.Title className="text-xl font-semibold">{t("today.stack.withdrawTitle")}</AlertDialog.Title>
          <AlertDialog.Description className="mt-3 text-ink-2">{t("today.stack.withdrawBody")}</AlertDialog.Description>
          {withdraw.error && (
            <p role="alert" className="mt-3 text-sm text-danger">
              {errorMessage(i18n, withdraw.error)}
            </p>
          )}
          <div className="mt-6 flex flex-wrap gap-3">
            <AlertDialog.Cancel asChild>
              <Button variant="secondary" disabled={withdraw.isPending}>
                {t("jobs.flow.cancel")}
              </Button>
            </AlertDialog.Cancel>
            <AlertDialog.Action asChild>
              <Button
                busy={withdraw.isPending}
                onClick={(event) => {
                  event.preventDefault();
                  withdraw.mutate(undefined, {
                    onSuccess: () => {
                      setOpen(false);
                      announce(t("today.stack.withdrawn"));
                    },
                  });
                }}
              >
                {t("today.stack.withdraw")}
              </Button>
            </AlertDialog.Action>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
