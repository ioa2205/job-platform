import { GmailNote } from "@/features/telegram/GmailNote";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { QueryState, Skeleton } from "@/components/States";
import { ConfirmAction } from "@/features/interviews/ConfirmAction";
import { openGmailConsent } from "@/features/onboarding/connect";
import { connectionsQueryOptions, profileKeys, useConnectGmail } from "@/features/onboarding/queries";
import { useI18n } from "@/i18n";
import { errorMessage } from "@/lib/errorMessage";
import { accountApi } from "./queries";
import { Row, Section, dangerAction, quietAction } from "./shared";

export function Connections() {
  const i18n = useI18n();
  const { t } = i18n;
  const query = useQuery(connectionsQueryOptions);
  const client = useQueryClient();
  const connect = useConnectGmail();
  const remove = useMutation({
    mutationFn: accountApi.gmailRemove,
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: profileKeys.connections });
      void client.invalidateQueries({ queryKey: ["assistant"] });
    },
  });
  const [failure, setFailure] = useState<string | null>(null);
  const start = () => {
    setFailure(null);
    connect.mutate(undefined, {
      onSuccess: ({ url }) => {
        openGmailConsent(url, "/settings/account");
      },
      onError: (error) => setFailure(errorMessage(i18n, error)),
    });
  };
  return (
    <Section title={t("settings.account.connected")}>
      <QueryState query={query} loading={<Skeleton className="h-24" />}>
        {(data) => {
          const gmail = data.items.find((item) => item.provider === "google");
          if (!gmail && !data.available.google) return null;
          return (
            <>
              {gmail?.status !== "active" && <GmailNote />}
              <Row
                title={gmail ? t("settings.account.gmailLinked", { email: gmail.email }) : t("settings.account.gmail")}
                detail={
                  gmail?.status === "needs_reconnect" ? (
                    <span className="text-apricot-deep">{t("settings.account.gmailBroken")}</span>
                  ) : gmail ? (
                    t("settings.account.gmailHelp")
                  ) : (
                    t("settings.account.gmailConnectHelp")
                  )
                }
                action={
                  gmail?.status === "active" ? (
                    <ConfirmAction
                      trigger={
                        <button type="button" className={dangerAction}>
                          {t("settings.account.disconnect")}
                        </button>
                      }
                      title={t("settings.account.disconnectTitle")}
                      body={t("settings.account.disconnectBody")}
                      action={t("settings.account.disconnect")}
                      busy={remove.isPending}
                      onConfirm={() => remove.mutate()}
                    />
                  ) : (
                    <button type="button" className={quietAction} disabled={connect.isPending} onClick={start}>
                      {gmail ? t("settings.account.reconnect") : t("settings.account.connect")}
                    </button>
                  )
                }
              />
            </>
          );
        }}
      </QueryState>
      {(failure || remove.error) && (
        <p role="alert" className="text-sm text-danger">
          {failure ?? errorMessage(i18n, remove.error)}
        </p>
      )}
    </Section>
  );
}
