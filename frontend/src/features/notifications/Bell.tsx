import { Link } from "@tanstack/react-router";
import { Icon } from "@/components/Icon";
import { useI18n } from "@/i18n";
import { useUnreadCount, type Audience } from "./queries";

export function Bell({ audience = "candidate" }: { audience?: Audience }) {
  const { t } = useI18n();
  const unread = useUnreadCount(audience).data ?? 0;
  return (
    <Link
      to={audience === "employer" ? "/employer/notifications" : "/notifications"}
      aria-label={unread ? t("notifications.bellUnread", { count: unread }) : t("notifications.bell")}
      className="relative flex size-11 shrink-0 items-center justify-center rounded-full text-ink-2 hover:bg-surface hover:text-ink"
    >
      <Icon name="bell" size={21} />
      {unread > 0 && (
        <span className="absolute -top-0.5 -right-0.5 flex min-w-5 justify-center rounded-full bg-apricot px-1 text-[0.6875rem] font-bold text-apricot-ink">
          {unread > 9 ? "9+" : unread}
        </span>
      )}
    </Link>
  );
}
