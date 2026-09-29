import { useQuery } from "@tanstack/react-query";
import type { Application } from "@/api/types";
import { connectionsQueryOptions } from "@/features/onboarding/queries";
import { useI18n } from "@/i18n";
import { BeforeISend } from "./BeforeISend";
import { MessageCard } from "./MessageCard";

export function ReviewView({
  application,
  company,
  title,
  onAdvance,
}: {
  application: Application;
  company: string | null;
  title: string;
  onAdvance: (message: string) => void;
}) {
  const { t } = useI18n();
  const connections = useQuery(connectionsQueryOptions);
  const gmail = connections.data?.items.find((item) => item.provider === "google" && item.status === "active")?.email;
  const preparing = application.status === "preparing";
  return (
    <div className="grid min-w-0 items-start gap-9 pb-20 lg:grid-cols-[minmax(0,1fr)_26rem] lg:gap-x-12 lg:pb-0">
      <div className="min-w-0">
        <h1 className="font-display text-display-md font-medium lg:text-display-lg">
          {company ? t("applications.reviewTitle", { company }) : t("applications.reviewTitlePlain")}
        </h1>
        <p className="mt-5 max-w-3xl text-lg leading-relaxed text-ink-2">
          {t(application.automatic?.available ? "applications.reviewLeadAuto" : "applications.reviewLeadManual")}
        </p>
        <div className="mt-8">
          {preparing ? (
            <div className="flex items-center gap-6 rounded-card bg-surface p-8 shadow-card">
              <div aria-hidden="true" className="relative h-40 w-32 shrink-0 overflow-hidden rounded-tile bg-canvas p-4">
                <span className="block h-2 w-2/3 rounded-full bg-ink/20" />
                {Array.from({ length: 7 }, (_, index) => (
                  <span key={index} className="mt-3 block h-1.5 rounded-full bg-ink/10" />
                ))}
                <span className="absolute inset-x-0 top-0 h-1/4 animate-read bg-linear-to-b from-transparent via-lime/70 to-transparent" />
              </div>
              <p role="status" className="text-lg font-semibold">
                {t("applications.preparing")}
              </p>
            </div>
          ) : (
            <MessageCard key={application.id} application={application} gmail={gmail} />
          )}
        </div>
      </div>
      <div className="min-w-0 lg:pt-2">
        {preparing ? (
          <div className="rounded-card bg-lime-soft p-6">
            <p className="font-semibold">{title}</p>
            <p className="mt-2 text-ink-3">{t("applications.usually")}</p>
          </div>
        ) : (
          <BeforeISend key={application.id} application={application} company={company} onAdvance={onAdvance} />
        )}
      </div>
    </div>
  );
}
