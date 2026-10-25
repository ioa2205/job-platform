import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { featureEvent } from "@/features/admin/featureEvents";
import { api, unwrap } from "@/api/client";
import { Button } from "@/components/Button";
import { discoveryInput } from "@/features/jobs/DiscoveryControls";
import { sessionKeys, useMe } from "@/features/session/queries";
import { useI18n } from "@/i18n";
import { errorMessage } from "@/lib/errorMessage";
import { StepHeading, StepPage } from "./OnboardingLayout";
import { useProfile } from "./queries";

export function MinimalSetup() {
  const i18n = useI18n();
  const { t } = i18n;
  const client = useQueryClient();
  const navigate = useNavigate();
  const me = useMe().data;
  const profile = useProfile();
  const [role, setRole] = useState<string | null>(null);
  const [location, setLocation] = useState<string | null>(null);
  const draft = useQuery({ queryKey: ["discovery-draft"], queryFn: () => unwrap(api.GET("/api/v1/discovery/draft")) });
  const {
    mutate: saveDraft,
    isSuccess: draftSaved,
    error: draftError,
  } = useMutation({ mutationFn: (body: { targetRole: string; location: string }) => unwrap(api.PUT("/api/v1/discovery/draft", { body })) });
  const roleValue = role ?? draft.data?.draft?.targetRole ?? profile.data?.preferences.targetRoles[0] ?? "";
  const locationValue = location ?? draft.data?.draft?.location ?? profile.data?.preferences.locations[0] ?? "";
  useEffect(() => {
    if (!draft.isSuccess || (role === null && location === null)) return;
    const timer = window.setTimeout(() => saveDraft({ targetRole: roleValue, location: locationValue }), 500);
    return () => window.clearTimeout(timer);
  }, [draft.isSuccess, role, location, roleValue, locationValue, saveDraft]);
  useEffect(() => {
    featureEvent("setup_started");
  }, []);
  const mutation = useMutation({
    mutationFn: (body: { targetRole: string; location?: string }) => unwrap(api.POST("/api/v1/discovery/setup", { body })),
    onSuccess: async (data) => {
      client.setQueryData(sessionKeys.me, data.user);
      await client.invalidateQueries({ queryKey: ["profile"] });
      await navigate({ to: "/jobs", search: { tab: "new" } });
    },
  });
  // Preferences already saved on the server resume across devices; the CV workflow remains optional.
  return (
    <StepPage>
      <StepHeading eyebrow={t("nav.jobs")} title={t("candidate.setupTitle")} lead={t("candidate.setupHelp")} />
      <form
        className="mt-8 max-w-xl space-y-5"
        onSubmit={(e) => {
          e.preventDefault();
          mutation.mutate({
            targetRole: roleValue,
            ...(location !== null || draft.data?.draft?.location !== undefined ? { location: locationValue } : {}),
          });
        }}
      >
        <label className="block">
          {t("candidate.targetRole")}
          <input
            required
            minLength={2}
            maxLength={100}
            className={discoveryInput}
            value={roleValue}
            onChange={(e) => setRole(e.target.value)}
          />
        </label>
        <label className="block">
          {t("candidate.optionalLocation")}
          <input maxLength={100} className={discoveryInput} value={locationValue} onChange={(e) => setLocation(e.target.value)} />
        </label>
        {draftSaved && (
          <p role="status" className="text-sm text-ink-3">
            {t("candidateRules.draft")}
          </p>
        )}
        {(draft.error || draftError) && (
          <p role="alert" className="text-danger">
            {errorMessage(i18n, draft.error ?? draftError)}
          </p>
        )}
        <Button type="submit" busy={mutation.isPending} disabled={!me}>
          {t("candidate.start")}
        </Button>
        {mutation.error && (
          <p role="alert" className="text-danger">
            {errorMessage(i18n, mutation.error)}
          </p>
        )}
      </form>
      <Link to="/onboarding/language" className="mt-5 inline-flex min-h-11 items-center font-semibold underline">
        {t("candidate.fullSetup")}
      </Link>
    </StepPage>
  );
}
