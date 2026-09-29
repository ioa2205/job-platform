import { SettingsNav } from "@/features/settings/SettingsNav";
import { createFileRoute, Link } from "@tanstack/react-router";
import { QueryState, Skeleton } from "@/components/States";
import { PreferencesForm } from "@/features/onboarding/PreferencesForm";
import { useProfile } from "@/features/onboarding/queries";
import { useI18n } from "@/i18n";
import { useDocumentTitle } from "@/lib/useDocumentTitle";

export const Route = createFileRoute("/_app/profile_/preferences")({ component: Page });
function Page() {
  const { t } = useI18n();
  const profile = useProfile();
  useDocumentTitle(t("profile.preferences.title"));
  return (
    <div className="mx-auto max-w-5xl pt-4">
      <SettingsNav />
      <QueryState query={profile} loading={<Skeleton className="h-96" />}>
        {(data) => (
          <PreferencesForm
            profile={data}
            firstTime={false}
            footer={
              <Link to="/profile" className="min-h-11 py-3 font-semibold text-ink-2">
                {t("profile.back")}
              </Link>
            }
          />
        )}
      </QueryState>
    </div>
  );
}
