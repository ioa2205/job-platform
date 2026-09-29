import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { Button } from "@/components/Button";
import { QueryState, Skeleton } from "@/components/States";
import { Brief } from "@/features/interviews/Brief";
import { ConfirmAction } from "@/features/interviews/ConfirmAction";
import { InterviewForm } from "@/features/interviews/InterviewForm";
import { InterviewHorizon } from "@/features/interviews/InterviewHorizon";
import { PracticeStack } from "@/features/interviews/PracticeStack";
import { useInterview, useRemoveInterview, useUpdateInterview } from "@/features/interviews/queries";
import { useI18n } from "@/i18n";
import { errorMessage } from "@/lib/errorMessage";
import { useDocumentTitle } from "@/lib/useDocumentTitle";

export const Route = createFileRoute("/_app/interviews_/$interviewId")({ component: Page });
function Page() {
  const { interviewId } = Route.useParams();
  const i18n = useI18n();
  const { t } = i18n;
  const navigate = useNavigate();
  const interview = useInterview(interviewId);
  const update = useUpdateInterview(interviewId);
  const remove = useRemoveInterview(interviewId);
  const [editing, setEditing] = useState(false);
  useDocumentTitle(interview.data?.title ?? t("nav.interviews"));
  return (
    <div className="pt-4">
      <Link to="/interviews" className="mb-7 inline-flex min-h-11 items-center font-semibold text-ink-2">
        {t("interviews.back")}
      </Link>
      <QueryState query={interview} loading={<Skeleton className="h-80 rounded-horizon" />}>
        {(item) => (
          <>
            {editing ? (
              <InterviewForm key={item.id} interview={item} onSaved={() => setEditing(false)} />
            ) : (
              <>
                <InterviewHorizon interview={item} />
                {item.status === "cancelled" && (
                  <p className="mt-6 rounded-panel bg-apricot-soft p-5 text-apricot-ink">{t("interviews.cancelled")}</p>
                )}
                <div className="mt-12 grid gap-10 lg:grid-cols-[26rem_minmax(0,1fr)] lg:gap-16">
                  <div className="order-2 lg:order-1">
                    <Brief interview={item} />
                  </div>
                  <div className="order-1 lg:order-2">
                    <PracticeStack interview={item} />
                  </div>
                </div>
                <div className="mt-12 flex flex-wrap items-center gap-3">
                  {item.applicationId && (
                    <Link
                      className="min-h-11 py-3 font-semibold text-ink-2"
                      to="/applications/$applicationId"
                      params={{ applicationId: item.applicationId }}
                    >
                      {t("interviews.application")}
                    </Link>
                  )}
                  <Button variant="secondary" onClick={() => setEditing(true)}>
                    {t("interviews.edit")}
                  </Button>
                  {item.status !== "cancelled" && (
                    <ConfirmAction
                      trigger={<Button variant="quiet">{t("interviews.cancel")}</Button>}
                      title={t("interviews.cancelTitle")}
                      body={t("interviews.cancelBody")}
                      action={t("interviews.cancel")}
                      onConfirm={() => update.mutate({ status: "cancelled" })}
                      busy={update.isPending}
                    />
                  )}
                  <ConfirmAction
                    trigger={<Button variant="quiet">{t("interviews.delete")}</Button>}
                    title={t("interviews.deleteTitle")}
                    body={t("interviews.deleteBody")}
                    action={t("interviews.delete")}
                    onConfirm={() => remove.mutate(undefined, { onSuccess: () => void navigate({ to: "/interviews" }) })}
                    busy={remove.isPending}
                  />
                </div>
                {(update.error || remove.error) && (
                  <p role="alert" className="mt-3 text-sm text-danger">
                    {errorMessage(i18n, update.error ?? remove.error)}
                  </p>
                )}
              </>
            )}
          </>
        )}
      </QueryState>
    </div>
  );
}
