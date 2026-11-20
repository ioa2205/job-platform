import { useQuery } from "@tanstack/react-query";
import { ErrorState, Skeleton } from "@/components/States";
import { invitationSettingsQueryOptions, useAllowCompany, useSetInvitationsAllowed } from "@/features/notifications/invitations";
import { useI18n } from "@/i18n";
import { announce } from "@/lib/announce";
import { errorMessage } from "@/lib/errorMessage";
import { Row, Section, quietAction } from "./shared";

/** "Employers I applied to may invite me to new vacancies" and the companies the candidate stopped (H10). */
export function Invitations() {
  const i18n = useI18n();
  const { t } = i18n;
  const query = useQuery(invitationSettingsQueryOptions);
  const set = useSetInvitationsAllowed();
  const allow = useAllowCompany();
  const error = set.error ?? allow.error;
  return (
    <Section title={t("reach.invitations.title")}>
      {query.isPending ? (
        <Skeleton className="my-4 h-16" />
      ) : query.isError ? (
        <div className="py-4">
          <ErrorState error={query.error} onRetry={() => void query.refetch()} />
        </div>
      ) : (
        <>
          <Row
            title={t("reach.invitations.setting")}
            detail={t("reach.invitations.settingHelp")}
            action={
              <button
                type="button"
                role="switch"
                aria-label={t("reach.invitations.setting")}
                aria-checked={query.data.allowed}
                disabled={set.isPending}
                onClick={() => set.mutate(!query.data.allowed, { onSuccess: () => announce(t("reach.invitations.saved")) })}
                className={`relative h-11 w-20 cursor-pointer rounded-full ${query.data.allowed ? "bg-lime" : "bg-canvas"}`}
              >
                <span className={`absolute top-1.5 size-8 rounded-full bg-ink ${query.data.allowed ? "left-10" : "left-1.5"}`} />
              </button>
            }
          />
          {query.data.optedOut.length > 0 && (
            <Row
              title={t("reach.invitations.stopped", { companies: query.data.optedOut.map((c) => c.name).join(", ") })}
              detail={
                <span className="flex flex-wrap gap-x-2">
                  {query.data.optedOut.map((c) => (
                    <button
                      key={c.companyId}
                      type="button"
                      disabled={allow.isPending}
                      className={quietAction}
                      onClick={() => allow.mutate(c.companyId, { onSuccess: () => announce(t("reach.invitations.saved")) })}
                    >
                      {t("reach.invitations.allowAgain", { company: c.name })}
                    </button>
                  ))}
                </span>
              }
            />
          )}
        </>
      )}
      {error && (
        <p role="alert" className="pb-4 text-sm text-danger">
          {errorMessage(i18n, error)}
        </p>
      )}
    </Section>
  );
}
