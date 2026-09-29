import { createFileRoute } from "@tanstack/react-router";
import { QueryState, Skeleton } from "@/components/States";
import { StepPage } from "@/features/onboarding/OnboardingLayout";
import { PreferencesForm } from "@/features/onboarding/PreferencesForm";
import { useProfile } from "@/features/onboarding/queries";
import { useMe } from "@/features/session/queries";
import { useI18n } from "@/i18n";
import { useDocumentTitle } from "@/lib/useDocumentTitle";

export const Route = createFileRoute("/onboarding/preferences")({ staticData: { setupStep: 4 }, component: Page });
function Page() {
  const { t } = useI18n();
  const profile = useProfile();
  const me = useMe().data;
  useDocumentTitle(t("onboarding.prefs.eyebrow"));
  return (
    <StepPage>
      <QueryState query={profile} loading={<Skeleton className="h-[34rem] rounded-card" />}>
        {(data) => (
          <PreferencesForm key={data.preferences.targetRoles.join("|")} profile={data} firstTime={me?.onboardingStep !== "done"} />
        )}
      </QueryState>
    </StepPage>
  );
}
