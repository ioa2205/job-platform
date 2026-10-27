import { Link } from "@tanstack/react-router";
import type { ComponentProps } from "react";
import type { Profile } from "@/api/types";
import { Icon } from "@/components/Icon";
import { useI18n } from "@/i18n";

type Tool = {
  to: "/applications" | "/profile/answers" | "/profile/preferences" | "/settings/account";
  icon: ComponentProps<typeof Icon>["name"];
  title: string;
  detail: string;
  count?: number;
  countLabel?: string;
};

export function ProfileTools({
  preferences,
  applicationCount,
  answerCount,
}: {
  preferences: Profile["preferences"];
  applicationCount?: number;
  answerCount?: number;
}) {
  const { t, formatNumber } = useI18n();
  const groups: Array<{ title: string; tools: Tool[] }> = [
    {
      title: t("cvExports.toolsMaterials"),
      tools: [
        {
          to: "/applications",
          icon: "document",
          title: t("cvExports.toolsApplications"),
          detail: t("cvExports.toolsApplicationsLead"),
          count: applicationCount,
          countLabel: applicationCount === undefined ? undefined : t("cvExports.toolsAppCount", { count: applicationCount }),
        },
        {
          to: "/profile/answers",
          icon: "message",
          title: t("profile.links.answers"),
          detail: t("cvExports.toolsAnswersLead"),
          count: answerCount,
          countLabel: answerCount === undefined ? undefined : t("profile.answerCount", { count: answerCount }),
        },
      ],
    },
    {
      title: t("cvExports.toolsSettings"),
      tools: [
        {
          to: "/profile/preferences",
          icon: "filters",
          title: t("cvExports.toolsPreferences"),
          detail: [preferences.targetRoles[0], preferences.locations[0]].filter(Boolean).join(" · ") || t("cvExports.toolsPreferencesLead"),
        },
        { to: "/settings/account", icon: "profile", title: t("settings.account.title"), detail: t("personal.accountHelp") },
      ],
    },
  ];
  return (
    <nav aria-labelledby="profile-tools-heading" className="mb-8 min-w-0">
      <h2 id="profile-tools-heading" className="mb-4 text-xl font-semibold">
        {t("cvExports.toolsTitle")}
      </h2>
      <div className="grid min-w-0 gap-6 lg:grid-cols-2 lg:gap-8">
        {groups.map((group) => (
          <section key={group.title} className="min-w-0">
            <h3 className="mb-3 text-sm font-medium text-ink-3">{group.title}</h3>
            <div className="grid min-w-0 grid-cols-2 gap-3">
              {group.tools.map((tool) => (
                <Link
                  key={tool.to}
                  to={tool.to}
                  className="group flex min-h-40 min-w-0 flex-col gap-4 rounded-panel bg-surface p-4 transition-colors hover:bg-lime-soft focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ink sm:p-5"
                >
                  <span className="flex items-center justify-between gap-2">
                    <span
                      aria-hidden="true"
                      className="flex size-10 shrink-0 items-center justify-center rounded-tile bg-canvas text-ink group-hover:bg-white/70"
                    >
                      <Icon name={tool.icon} size={20} />
                    </span>
                    {tool.count !== undefined && (
                      <span aria-label={tool.countLabel} className="rounded-full bg-canvas px-2.5 py-1 text-xs font-semibold text-ink-2">
                        {formatNumber(tool.count)}
                      </span>
                    )}
                  </span>
                  <span className="block min-w-0 flex-1">
                    <strong className="block leading-snug font-semibold wrap-anywhere">{tool.title}</strong>
                    <span className="mt-1.5 block text-sm leading-relaxed wrap-anywhere text-ink-3">{tool.detail}</span>
                  </span>
                  <span aria-hidden="true" className="self-end text-ink-3 transition-transform group-hover:translate-x-0.5">
                    <Icon name="arrowRight" size={17} />
                  </span>
                </Link>
              ))}
            </div>
          </section>
        ))}
      </div>
    </nav>
  );
}
