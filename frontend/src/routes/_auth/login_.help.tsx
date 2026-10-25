import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { Icon } from "@/components/Icon";
import { AuthHeading, BackLink } from "@/features/auth/parts";
import { authConfigQueryOptions } from "@/features/session/queries";
import { useI18n } from "@/i18n";
import { config, supportLink } from "@/lib/config";
import { useDocumentTitle } from "@/lib/useDocumentTitle";

export const Route = createFileRoute("/_auth/login_/help")({
  staticData: { authPanel: "help", authFoot: "never" },
  component: CantGetIn,
});

const optionClass =
  "group flex min-h-20 items-center gap-4 rounded-panel bg-surface px-5 py-4 transition-[translate,background-color] duration-300 ease-[cubic-bezier(.34,1.56,.64,1)] hover:translate-x-1 hover:bg-lime-soft sm:px-6";

function Option({ title, body }: { title: string; body: string }): ReactNode {
  return (
    <>
      <span className="flex flex-1 flex-col gap-1">
        <span className="font-semibold text-ink">{title}</span>
        <span className="text-[0.9375rem] leading-snug text-ink-2">{body}</span>
      </span>
      <Icon name="chevronRight" className="shrink-0 text-ink-3 group-hover:text-ink" />
    </>
  );
}

/** "Can't get in?" (D09 A05): pick what happened; each choice leads to a way that still works. */
function CantGetIn() {
  const { t } = useI18n();
  const auth = useQuery(authConfigQueryOptions).data;
  useDocumentTitle(t("auth.help.title"));

  return (
    <>
      <BackLink label={t("auth.help.back")} />
      <AuthHeading title={t("auth.help.title")} lead={t("auth.help.lead")} />
      <ul className="mt-10 flex flex-col gap-3">
        {auth?.phoneEnabled && (
          <li>
            <Link to="/login" className={optionClass}>
              <Option title={t("auth.help.lostTelegram")} body={t("auth.help.lostTelegramBody")} />
            </Link>
          </li>
        )}
        {auth?.telegramEnabled && (
          <li>
            <Link to="/login/telegram" className={optionClass}>
              <Option title={t("auth.help.newNumber")} body={t("auth.help.newNumberBody")} />
            </Link>
          </li>
        )}
        <li>
          <Link to="/login/email" className={optionClass}>
            <Option title={t("auth.help.email")} body={t("auth.help.emailBody")} />
          </Link>
        </li>
        <li>
          <a href={supportLink} target="_blank" rel="noopener noreferrer" className={optionClass}>
            <Option
              title={t("auth.help.neither")}
              body={
                config.supportTelegram ? t("auth.help.neitherBody", { handle: config.supportTelegram }) : t("candidateRules.contactPending")
              }
            />
          </a>
        </li>
      </ul>
    </>
  );
}
