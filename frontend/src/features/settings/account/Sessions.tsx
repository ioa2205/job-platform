import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { QueryState, Skeleton } from "@/components/States";
import { useI18n } from "@/i18n";
import { announce } from "@/lib/announce";
import { formatAgo } from "@/lib/dates";
import { errorMessage } from "@/lib/errorMessage";
import { useNow } from "@/lib/useNow";
import { accountApi, sessionsOptions } from "./queries";
import { Row, Section, quietAction } from "./shared";

export function Sessions() {
  const i18n = useI18n();
  const { t, locale } = i18n;
  const now = useNow(60_000);
  const query = useQuery(sessionsOptions);
  const client = useQueryClient();
  const logout = useMutation({
    mutationFn: accountApi.logoutSession,
    onSuccess: () => void client.invalidateQueries({ queryKey: sessionsOptions.queryKey }),
  });
  const others = useMutation({
    mutationFn: accountApi.logoutOthers,
    onSuccess: ({ revoked }) => {
      void client.invalidateQueries({ queryKey: sessionsOptions.queryKey });
      announce(t("settings.account.loggedOut", { count: revoked }));
    },
  });
  return (
    <Section title={t("settings.account.sessions")}>
      <QueryState query={query} loading={<Skeleton className="h-24" />}>
        {(data) => (
          <>
            {data.items.map((session) => (
              <Row
                key={session.id}
                title={i18n.tCode("settings.sessionMethod", session.method) ?? t("settings.account.unknownDevice")}
                detail={`${session.device || t("settings.account.unknownDevice")} · ${t("settings.account.active", { ago: formatAgo(session.lastUsedAt, now, locale) })}`}
                action={
                  session.current ? (
                    <span className="text-sm font-semibold text-lime-deep">{t("settings.account.thisDevice")}</span>
                  ) : (
                    <button type="button" className={quietAction} disabled={logout.isPending} onClick={() => logout.mutate(session.id)}>
                      {t("settings.account.logOut")}
                    </button>
                  )
                }
              />
            ))}
            {data.items.some((item) => !item.current) && (
              <Row
                title={t("settings.account.logOutOthers")}
                action={
                  <button type="button" className={quietAction} disabled={others.isPending} onClick={() => others.mutate()}>
                    {t("settings.account.logOutOthers")}
                  </button>
                }
              />
            )}
            {(logout.error || others.error) && (
              <p role="alert" className="text-sm text-danger">
                {errorMessage(i18n, logout.error ?? others.error)}
              </p>
            )}
          </>
        )}
      </QueryState>
    </Section>
  );
}
