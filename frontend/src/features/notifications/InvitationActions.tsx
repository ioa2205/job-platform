import { Link } from "@tanstack/react-router";
import { useState } from "react";
import type { NotificationItem } from "@/api/types";
import { buttonClass } from "@/components/buttonStyles";
import { Button } from "@/components/Button";
import { useI18n } from "@/i18n";
import { announce } from "@/lib/announce";
import { errorMessage } from "@/lib/errorMessage";
import { useStopCompany } from "./invitations";
import { notificationTarget } from "./notifications";
import { useMarkRead } from "./queries";

/** Open and "Don't invite me again (this company)" under an employer's invitation (HIRING_PLAN.md H10). */
export function InvitationActions({ item }: { item: NotificationItem }) {
  const i18n = useI18n();
  const { t } = i18n;
  const stop = useStopCompany();
  const mark = useMarkRead("candidate");
  const [stopped, setStopped] = useState(false);
  const invitationId = typeof item.data.invitationId === "string" ? item.data.invitationId : "";
  const read = () => {
    if (!item.readAt) mark.mutate({ ids: [item.id] });
  };
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2">
      <Link to={notificationTarget(item) as "/today"} onClick={read} className={buttonClass({ variant: "secondary" })}>
        {t("reach.invitations.open")}
      </Link>
      {stopped ? (
        <p role="status" className="text-sm text-ink-2">
          {t("reach.invitations.optedOut")}
        </p>
      ) : (
        invitationId && (
          <Button
            variant="quiet"
            busy={stop.isPending}
            onClick={() =>
              stop.mutate(invitationId, {
                onSuccess: () => {
                  setStopped(true);
                  read();
                  announce(t("reach.invitations.optedOut"));
                },
              })
            }
          >
            {t("reach.invitations.optOut")}
          </Button>
        )
      )}
      {stop.error && (
        <p role="alert" className="w-full text-sm text-danger">
          {errorMessage(i18n, stop.error)}
        </p>
      )}
    </div>
  );
}
