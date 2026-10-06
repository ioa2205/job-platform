import { Link } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { AlertDialog } from "radix-ui";
import { useEffect, useState, type ReactNode } from "react";
import { isApiError } from "@/api/errors";
import type { Application, Match, VacancyDetail } from "@/api/types";
import { Button } from "@/components/Button";
import { buttonClass } from "@/components/buttonStyles";
import { QueryState } from "@/components/States";
import { useI18n } from "@/i18n";
import { announce } from "@/lib/announce";
import { errorMessage } from "@/lib/errorMessage";
import { warningFlags } from "./format";
import { CvLanguageControl } from "@/features/applications/CvLanguageControl";
import type { LanguageChoice } from "@/lib/material-language";
import { jobsKeys, useApplication, useRetryApplication, useStartApplication, type Confirmations } from "./queries";

export function ApplyFlow({
  vacancy,
  match,
  children,
  disabled = false,
  existingApplicationId,
}: {
  vacancy: VacancyDetail;
  match: Match;
  children: (busy: boolean) => ReactNode;
  disabled?: boolean;
  existingApplicationId?: string;
}) {
  const i18n = useI18n();
  const { t } = i18n;
  const start = useStartApplication(match.id, vacancy.id);
  const [application, setApplication] = useState<Application | null>(null);
  const [confirmation, setConfirmation] = useState<"repeat" | "risk" | null>(null);
  const [approved, setApproved] = useState<Confirmations>({});
  const [language, setLanguage] = useState<LanguageChoice>("auto");
  const flags = warningFlags(vacancy.flags);
  const original = vacancy.sources.find((s) => s.url && /^https?:\/\//.test(s.url))?.url;
  function begin(body: Confirmations) {
    start.mutate(body, {
      onSuccess: ({ application: app }) => {
        setConfirmation(null);
        setApplication(app);
        announce(
          t(app.status === "preparing" ? "jobs.flow.preparing" : app.status === "prepared" ? "jobs.flow.ready" : "jobs.flow.recorded"),
        );
      },
      onError: (error) => {
        if (isApiError(error) && error.status === 409 && ["recent_application_to_employer", "likely_scam"].includes(error.code)) {
          setApproved(body);
          setConfirmation(error.code === "likely_scam" ? "risk" : "repeat");
        } else setConfirmation(null);
      },
    });
  }
  if (application) return <ApplicationProgress key={application.id} initial={application} />;
  return (
    <AlertDialog.Root
      open={confirmation !== null}
      onOpenChange={(open) => {
        if (!open && !start.isPending) setConfirmation(null);
      }}
    >
      {vacancy.status === "active" && !existingApplicationId && (
        <CvLanguageControl
          value={language}
          onChange={setLanguage}
          disabled={start.isPending}
          description={[vacancy.description, ...vacancy.requirements].join("\n")}
        />
      )}
      <div className="flex flex-wrap items-center gap-2">
        {match.decision === "apply" && existingApplicationId ? (
          <Link
            to="/applications/$applicationId"
            params={{ applicationId: existingApplicationId }}
            className={buttonClass({ variant: "lime" })}
          >
            {t("jobs.openApplication")}
          </Link>
        ) : (
          vacancy.status === "active" && (
            <AlertDialog.Trigger asChild>
              <Button
                variant="lime"
                busy={start.isPending}
                disabled={disabled}
                onClick={(event) => {
                  event.preventDefault();
                  setApproved({});
                  begin(language === "auto" ? {} : { language });
                }}
              >
                {t(match.decision === "apply" ? "jobs.openApplication" : "jobs.apply")}
              </Button>
            </AlertDialog.Trigger>
          )
        )}
        {children(start.isPending)}
      </div>
      {start.error && !confirmation && (
        <div role="alert" className="mt-4 text-sm text-apricot">
          <p>{errorMessage(i18n, start.error)}</p>
          {isApiError(start.error) && start.error.code === "blocked_company" && (
            <Link to="/profile/preferences" className="inline-flex min-h-11 items-center font-semibold text-lime">
              {t("jobs.flow.editList")}
            </Link>
          )}
          {isApiError(start.error) && start.error.code === "no_apply_method" && original && (
            <a
              href={original}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center font-semibold text-lime"
            >
              {t("jobs.original")} ↗
            </a>
          )}
        </div>
      )}
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="fixed inset-0 z-40 bg-ink/50" />
        <AlertDialog.Content className="fixed top-1/2 left-1/2 z-50 max-h-[85dvh] w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-card bg-surface p-6 text-ink shadow-menu sm:p-8">
          <AlertDialog.Title
            className={`text-xl font-semibold ${confirmation === "risk" ? "rounded-panel bg-apricot-soft p-4 text-apricot-ink" : ""}`}
          >
            {confirmation === "risk"
              ? t("jobs.flow.riskTitle")
              : t("jobs.flow.repeatTitle", { company: vacancy.company ?? t("onboarding.done.noCompany") })}
          </AlertDialog.Title>
          {confirmation === "risk" && flags.length > 0 && (
            <ul className="mt-4 space-y-2 text-sm text-apricot-ink">
              {flags.map((flag, index) => (
                <li key={index}>{i18n.tCode("flags", flag.code) ?? t("flags.fallback")}</li>
              ))}
            </ul>
          )}
          <AlertDialog.Description className="mt-4 leading-relaxed text-ink-2">
            {t(confirmation === "risk" ? "jobs.flow.riskBody" : "jobs.flow.repeatBody")}
          </AlertDialog.Description>
          <div className="mt-6 flex flex-wrap gap-3">
            <AlertDialog.Cancel asChild>
              <Button variant="secondary" disabled={start.isPending}>
                {t(confirmation === "risk" ? "jobs.flow.dontApply" : "jobs.flow.cancel")}
              </Button>
            </AlertDialog.Cancel>
            <AlertDialog.Action asChild>
              <Button
                busy={start.isPending}
                className="h-auto min-h-11 py-3 whitespace-normal"
                onClick={(event) => {
                  event.preventDefault();
                  begin({ ...approved, ...(confirmation === "risk" ? { confirmRisk: true } : { confirmRepeat: true }) });
                }}
              >
                {t(confirmation === "risk" ? "jobs.flow.riskConfirm" : "jobs.flow.repeatConfirm")}
              </Button>
            </AlertDialog.Action>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}

function ApplicationProgress({ initial }: { initial: Application }) {
  const i18n = useI18n();
  const { t } = i18n;
  const client = useQueryClient();
  const state = client.getQueryState<Application>(jobsKeys.application(initial.id));
  const attempts = (state?.dataUpdateCount ?? 0) + (state?.errorUpdateCount ?? 0);
  const [pollStart, setPollStart] = useState(attempts);
  const query = useApplication(initial, pollStart);
  const retry = useRetryApplication(initial.id, initial.vacancyId);
  const status = query.data.status;
  useEffect(() => {
    if (status === "prepared" || status === "failed") announce(t(status === "prepared" ? "jobs.flow.ready" : "jobs.flow.failed"));
  }, [status, t]);
  return (
    <QueryState query={query}>
      {(current) => (
        <div>
          <p
            role="status"
            className={`rounded-panel p-5 ${current.status === "failed" ? "bg-apricot-soft text-apricot-ink" : "bg-lime-soft text-ink"}`}
          >
            {current.status === "preparing"
              ? t("jobs.flow.preparing")
              : current.status === "prepared"
                ? t("jobs.flow.ready")
                : current.status === "failed"
                  ? t("jobs.flow.failed")
                  : (i18n.tCode("jobs.applicationStatus", current.status) ?? t("jobs.applicationStatus.fallback"))}
          </p>
          {current.status === "preparing" && attempts - pollStart >= 40 && (
            <p className="mt-3 text-sm text-on-night-2">{t("jobs.flow.waiting")}</p>
          )}
          {query.error && (
            <p role="alert" className="mt-3 text-apricot">
              {errorMessage(i18n, query.error)}
            </p>
          )}
          {retry.error && (
            <p role="alert" className="mt-3 text-apricot">
              {errorMessage(i18n, retry.error)}
            </p>
          )}
          <div className="mt-4 flex flex-wrap gap-2">
            {current.status === "failed" && (
              <Button
                variant="lime"
                busy={retry.isPending}
                onClick={() =>
                  retry.mutate(undefined, {
                    onSuccess: () => {
                      const next = client.getQueryState(jobsKeys.application(initial.id));
                      setPollStart((next?.dataUpdateCount ?? 0) + (next?.errorUpdateCount ?? 0));
                    },
                  })
                }
              >
                {t("states.retry")}
              </Button>
            )}
            <Link to="/applications/$applicationId" params={{ applicationId: initial.id }} className={buttonClass({ variant: "night" })}>
              {t("jobs.openApplication")}
            </Link>
          </div>
        </div>
      )}
    </QueryState>
  );
}
