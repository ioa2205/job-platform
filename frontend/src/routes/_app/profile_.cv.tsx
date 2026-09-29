import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { QueryState, Skeleton } from "@/components/States";
import { CvUpload } from "@/features/onboarding/CvUpload";
import { documentName } from "@/features/onboarding/cvFile";
import { latestDocument, useProfile } from "@/features/onboarding/queries";
import { useI18n } from "@/i18n";
import { formatDay } from "@/lib/dates";
import { useDocumentTitle } from "@/lib/useDocumentTitle";

export const Route = createFileRoute("/_app/profile_/cv")({ component: Page });
function Page() {
  const { t, locale } = useI18n();
  const navigate = useNavigate();
  const profile = useProfile();
  useDocumentTitle(t("profile.cv.title"));
  return (
    <div className="mx-auto max-w-4xl pt-4">
      <Link to="/profile" className="inline-flex min-h-11 items-center font-semibold text-ink-2">
        {t("profile.back")}
      </Link>
      <h1 className="mt-4 font-display text-display-md font-medium lg:text-display-lg">{t("profile.cv.title")}</h1>
      <p className="mt-4 text-lg leading-relaxed text-ink-2">{t("profile.cv.lead")}</p>
      <QueryState query={profile} loading={<Skeleton className="mt-8 h-80" />}>
        {(data) => (
          <>
            {latestDocument(data) && (
              <p className="mt-7 text-sm text-ink-3">
                {t("profile.cv.current", {
                  name: documentName(latestDocument(data)!, t("onboarding.cv.yourAnswers")),
                  day: formatDay(latestDocument(data)!.createdAt, locale),
                })}
              </p>
            )}
            <CvUpload allowQuestions={false} onProcessed={() => void navigate({ to: "/profile" })} />
          </>
        )}
      </QueryState>
    </div>
  );
}
