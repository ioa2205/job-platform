import { PersonalDetails } from "@/features/settings/account/PersonalDetails";
import { SettingsNav } from "@/features/settings/SettingsNav";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { QueryState, Skeleton } from "@/components/States";
import { profileQueryOptions } from "@/features/onboarding/queries";
import { Connections } from "@/features/settings/account/Connections";
import { Invitations } from "@/features/settings/account/Invitations";
import { LoginMethods } from "@/features/settings/account/LoginMethods";
import { Messages } from "@/features/settings/account/Messages";
import { Sessions } from "@/features/settings/account/Sessions";
import { YourData } from "@/features/settings/account/YourData";
import { authConfigQueryOptions, useMe } from "@/features/session/queries";
import { useI18n } from "@/i18n";
import { formatDate } from "@/lib/dates";
import { announce } from "@/lib/announce";
import { config } from "@/lib/config";
import { useDocumentTitle } from "@/lib/useDocumentTitle";
import { useNow } from "@/lib/useNow";

export const Route = createFileRoute("/_app/settings/account")({
  validateSearch: (search: Record<string, unknown>): { connected?: "google"; linked?: "google"; error?: string } => ({
    connected: search.connected === "google" ? "google" : undefined,
    linked: search.linked === "google" ? "google" : undefined,
    error: typeof search.error === "string" ? search.error.slice(0, 40) : undefined,
  }),
  component: Page,
});

function Page() {
  const i18n = useI18n();
  const { t, locale } = i18n;
  const now = useNow(60_000);
  const search = Route.useSearch();
  const navigate = useNavigate();
  const shown = useRef(false);
  const [returnError] = useState(search.error);
  const user = useMe().data;
  const auth = useQuery(authConfigQueryOptions);
  const profile = useQuery(profileQueryOptions);
  useDocumentTitle(t("settings.account.title"));
  useEffect(() => {
    if (shown.current || !(search.connected || search.linked || search.error)) return;
    shown.current = true;
    if (search.connected) announce(t("settings.account.gmailDone"));
    else if (search.linked) announce(t("settings.account.googleDone"));
    void navigate({ to: "/settings/account", search: {}, replace: true });
  }, [search.connected, search.linked, search.error, navigate, t]);
  if (!user) return null;
  const created = new Date(user.createdAt);
  const date = formatDate(created, locale, {
    day: "numeric",
    month: "long",
    ...(created.getFullYear() !== new Date(now).getFullYear() ? { year: "numeric" as const } : {}),
  });
  return (
    <div className="pt-4">
      <SettingsNav />
      <h1 className="font-display text-display-md font-medium lg:text-display-lg">{t("settings.account.title")}</h1>
      <p className="mt-4 text-lg text-ink-2">
        {t("settings.account.lead", {
          name: user.displayName || user.email || user.phone || t("account.fallbackName"),
          app: config.appName,
          date,
        })}
      </p>
      {returnError && (
        <p role="alert" className="mt-5 rounded-panel bg-apricot-soft p-4 text-apricot-ink">
          {i18n.tCode("errors", returnError) ?? t("errors.unknown")}
        </p>
      )}
      <div className="mt-12 grid gap-x-8 gap-y-12 lg:grid-cols-2">
        <div className="min-w-0 space-y-12">
          <PersonalDetails user={user} />
          <QueryState query={auth} loading={<Skeleton className="h-48" />}>
            {(data) => <LoginMethods user={user} config={data} />}
          </QueryState>
          <Sessions />
        </div>
        <div className="space-y-12">
          <QueryState query={profile} loading={<Skeleton className="h-40" />}>
            {(data) => <Messages user={user} preferences={data.preferences} />}
          </QueryState>
          {/* HIRING_PLAN.md H10: invitations from employers the person applied to. */}
          <Invitations />
          <Connections />
          <YourData user={user} />
        </div>
      </div>
    </div>
  );
}
