import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { api, unwrap } from "@/api/client";
import { Icon } from "@/components/Icon";
import { QueryState, Skeleton } from "@/components/States";
import { DetailView } from "@/features/applications/DetailView";
import { applicationsKeys, applicationsListOptions, useApplication } from "@/features/applications/queries";
import { ReviewView } from "@/features/applications/ReviewView";
import { ScheduledView } from "@/features/applications/ScheduledView";
import { applicationView } from "@/features/applications/status";
import { vacancyQueryOptions } from "@/features/jobs/queries";
import { profileKeys, useToday } from "@/features/onboarding/queries";
import { useI18n } from "@/i18n";
import { announce } from "@/lib/announce";
import { useDocumentTitle } from "@/lib/useDocumentTitle";

export const Route = createFileRoute("/_app/applications_/$applicationId")({
  validateSearch: (search: Record<string, unknown>): { from?: "today" } => (search.from === "today" ? { from: "today" } : {}),
  component: Page,
});

function Page() {
  const { t } = useI18n();
  const { applicationId } = Route.useParams();
  const { from } = Route.useSearch();
  const navigate = useNavigate();
  const client = useQueryClient();
  const application = useApplication(applicationId);
  const list = useQuery(applicationsListOptions);
  const vacancy = useQuery({ ...vacancyQueryOptions(application.data?.vacancyId ?? ""), enabled: !!application.data?.vacancyId });
  const today = useToday();
  const preparedIds = today.data?.prepared.map((item) => item.applicationId) ?? [];
  const flowIds = from === "today" && !preparedIds.includes(applicationId) ? [applicationId, ...preparedIds] : preparedIds;
  const listed = list.data?.items.find((item) => item.id === applicationId);
  const title = vacancy.data?.vacancy.title ?? listed?.vacancy.title ?? t("nav.applications");
  const company = vacancy.data?.vacancy.company ?? listed?.vacancy.company ?? null;
  useDocumentTitle(title);
  const onAdvance = async (message: string) => {
    announce(message);
    if (from !== "today") return;
    const latest = await unwrap(api.GET("/api/v1/today"));
    client.setQueryData(profileKeys.today, latest);
    void client.invalidateQueries({ queryKey: applicationsKeys.list });
    const next = latest.prepared.find((item) => item.applicationId !== applicationId);
    if (next)
      await navigate({ to: "/applications/$applicationId", params: { applicationId: next.applicationId }, search: { from: "today" } });
    else await navigate({ to: "/today" });
  };
  const flowIndex = flowIds.indexOf(applicationId);
  return (
    <div className="pb-12">
      <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <Link
          to={from === "today" ? "/today" : "/applications"}
          className="inline-flex min-h-11 items-center gap-2 font-semibold text-ink-2"
        >
          <Icon name="arrowLeft" />
          {t(from === "today" ? "applications.backToday" : "applications.backApplications")}
        </Link>
        {from === "today" && flowIds.length > 0 && (
          <div className="flex items-center gap-3">
            <div aria-hidden="true" className="flex items-center gap-1">
              {flowIds.map((id) => (
                <span key={id} className={`${id === applicationId ? "h-2 w-6 bg-ink" : "size-2 bg-ink/20"} rounded-full`} />
              ))}
            </div>
            <p className="text-sm font-semibold">{t("applications.flow", { n: Math.max(1, flowIndex + 1), total: flowIds.length })}</p>
          </div>
        )}
      </div>
      <QueryState
        query={application}
        loading={
          <div className="grid gap-8 lg:grid-cols-2">
            <Skeleton className="h-[30rem]" />
            <Skeleton className="h-80" />
          </div>
        }
      >
        {(data) =>
          applicationView(data.status) === "review" ? (
            <ReviewView key={data.id} application={data} title={title} company={company} onAdvance={(message) => void onAdvance(message)} />
          ) : applicationView(data.status) === "scheduled" ? (
            <ScheduledView application={data} company={company} />
          ) : (
            <DetailView application={data} title={title} company={company} onAdvance={(message) => void onAdvance(message)} />
          )
        }
      </QueryState>
    </div>
  );
}
