import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { Button } from "@/components/Button";
import { Icon, type IconName } from "@/components/Icon";
import { EmptyState, QueryState, Skeleton } from "@/components/States";
import { InvitationActions } from "./InvitationActions";
import { dayGroups, notificationTarget, notificationText } from "./notifications";
import { useMarkRead, useNotifications, type Audience } from "./queries";
import { useI18n } from "@/i18n";
import { formatTime } from "@/lib/dates";
import { useDocumentTitle } from "@/lib/useDocumentTitle";
import { useNow } from "@/lib/useNow";

const needsYou = new Set([
  "employer_applicants_waiting",
  "application_needs_you",
  "application_answers_needed",
  "application_failed",
  "follow_up_due",
  "interview_reminder",
  "mailbox_disconnected",
  "channel_degraded",
]);
function iconFor(kind: string): IconName {
  if (kind === "match" || kind === "digest" || kind === "employer_invitation") return "jobs";
  if (kind === "employer_new_applicant" || kind === "employer_applicants_waiting") return "applications";
  if (kind === "interview_reminder") return "interviews";
  if (kind.startsWith("application_") || kind === "follow_up_due") return "applications";
  return "bell";
}

/** The inbox page for one audience: job search or the hiring workspace. `aside` sits beside the list on wide screens. */
export function NotificationsPage({ audience = "candidate", aside }: { audience?: Audience; aside?: ReactNode }) {
  const i18n = useI18n();
  const { t, locale } = i18n;
  const query = useNotifications(audience);
  const mark = useMarkRead(audience);
  const now = useNow(60_000);
  useDocumentTitle(t("notifications.title"));
  const items = query.data?.pages.flatMap((page) => page.items) ?? [];
  const unread = query.data?.pages[0]?.unread ?? 0;
  return (
    <div className="mx-auto max-w-5xl pt-4">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-display-md font-medium lg:text-display-lg">{t("notifications.title")}</h1>
          <p className="mt-4 text-lg text-ink-2">{t("notifications.lead")}</p>
        </div>
        {unread > 0 && (
          <button
            type="button"
            onClick={() => mark.mutate({ all: true })}
            disabled={mark.isPending}
            className="min-h-11 cursor-pointer font-semibold text-ink-2 hover:text-ink"
          >
            {t("notifications.markAll")}
          </button>
        )}
      </header>
      <div className={aside ? "mt-10 grid items-start gap-x-8 gap-y-12 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]" : "mt-10"}>
        <div className="min-w-0">
          <QueryState
            query={query}
            loading={<Skeleton className="h-56" />}
            isEmpty={(data) => data.pages[0]?.items.length === 0}
            empty={<EmptyState title={t("notifications.empty")} body={t("notifications.emptyBody")} />}
          >
            {() => (
              <div className="space-y-10">
                {dayGroups(items, now, i18n).map((group) => (
                  <section key={group.label}>
                    <h2 className="mb-4 text-[0.9375rem] font-semibold text-ink-3">{group.label}</h2>
                    <div className="space-y-3">
                      {group.items.map((item) => (
                        <div key={item.id} className="flex items-start gap-4 rounded-card bg-surface p-5 sm:p-6">
                          <span
                            className={`flex size-11 shrink-0 items-center justify-center rounded-tile ${needsYou.has(item.kind) ? "bg-apricot-soft text-apricot-ink" : "bg-lime-soft text-lime-ink"}`}
                          >
                            <Icon name={iconFor(item.kind)} size={20} />
                          </span>
                          <div className="min-w-0 flex-1">
                            <Link
                              to={notificationTarget(item) as "/today"}
                              onClick={() => {
                                if (!item.readAt) mark.mutate({ ids: [item.id] });
                              }}
                              className={`block min-h-11 leading-relaxed hover:underline ${item.readAt ? "text-ink-2" : "font-semibold text-ink"}`}
                            >
                              {notificationText(item, i18n)}
                            </Link>
                            <p className="mt-1 text-sm text-ink-3">{formatTime(item.createdAt, locale)}</p>
                            {item.kind === "employer_invitation" && <InvitationActions item={item} />}
                          </div>
                          {!item.readAt && <span className="mt-2 size-2.5 shrink-0 rounded-full bg-lime-deep" aria-hidden="true" />}
                        </div>
                      ))}
                    </div>
                  </section>
                ))}
                {query.hasNextPage && (
                  <Button variant="secondary" busy={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>
                    {t("notifications.older")}
                  </Button>
                )}
              </div>
            )}
          </QueryState>
        </div>
        {aside && <aside className="min-w-0">{aside}</aside>}
      </div>
    </div>
  );
}
