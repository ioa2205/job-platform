import { createFileRoute } from "@tanstack/react-router";
import { TelegramSettings } from "@/features/employer/TelegramSettings";
import { useWorkspace } from "@/features/employer/workspace";
import { NotificationsPage } from "@/features/notifications/NotificationsPage";

/**
 * The hiring workspace's own inbox: applicants, postings and verification, with what this member hears in Telegram
 * about the selected company (HIRING_PLAN.md H5). Job-search news stays in /notifications.
 */
export const Route = createFileRoute("/employer/notifications")({ component: EmployerNotifications });

function EmployerNotifications() {
  const { me, selected } = useWorkspace();
  return (
    <NotificationsPage
      audience="employer"
      aside={selected && me ? <TelegramSettings key={selected.id} company={selected} telegramLinked={me.telegram.linked} /> : undefined}
    />
  );
}
