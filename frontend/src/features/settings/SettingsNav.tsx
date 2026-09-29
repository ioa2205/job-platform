import { Link } from "@tanstack/react-router";
import { useI18n } from "@/i18n";

export function SettingsNav() {
  const { t } = useI18n();
  return (
    <nav aria-label={t("personal.settings")} className="mb-8 flex flex-wrap gap-2">
      {(
        [
          ["/profile/preferences", "personal.preferences"],
          ["/settings/assistant", "personal.assistant"],
          ["/settings/account", "settings.account.title"],
        ] as const
      ).map(([to, label]) => (
        <Link
          key={to}
          to={to}
          activeProps={{ "aria-current": "page" }}
          className="inline-flex min-h-11 items-center rounded-full bg-surface px-5 text-sm font-semibold text-ink-2 hover:bg-lime-soft data-[status=active]:bg-ink data-[status=active]:text-white"
        >
          {t(label)}
        </Link>
      ))}
    </nav>
  );
}
