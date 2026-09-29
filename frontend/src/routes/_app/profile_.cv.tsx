import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { CvDocument } from "@/features/applications/CvDocument";
import { profileCvOptions } from "@/features/profile/queries";
import { DownloadLink } from "@/features/telegram/DownloadLink";
import { buttonClass } from "@/components/buttonStyles";
import { config } from "@/lib/config";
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
  const preview = useQuery(profileCvOptions);
  useDocumentTitle(t("cv.preview"));
  return (
    <div className="mx-auto max-w-4xl pt-4">
      <Link to="/profile" className="inline-flex min-h-11 items-center font-semibold text-ink-2">
        {t("profile.back")}
      </Link>
      <h1 className="mt-4 font-display text-display-md font-medium lg:text-display-lg">{t("cv.preview")}</h1>
      <p className="mt-4 text-lg leading-relaxed text-ink-2">{t("cv.previewLead")}</p>
      <section className="mt-8 rounded-card bg-surface p-3 sm:p-6" aria-label={t("cv.preview")}>
        <QueryState query={preview} loading={<Skeleton className="mt-6 h-80" />}>
          {({ cv, language }) => {
            const hasContent =
              cv.headline ||
              cv.summary ||
              cv.location ||
              [
                cv.contacts,
                cv.experience,
                cv.education,
                cv.projects,
                cv.skills,
                cv.languages,
                cv.certificates,
                cv.achievements,
                cv.volunteering,
              ].some((items) => items?.length);
            return hasContent ? (
              <>
                <div className="flex justify-end px-3 pt-3">
                  <DownloadLink
                    href={`${config.apiUrl}/api/v1/profile/cv.pdf`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={buttonClass({ variant: "primary" })}
                  >
                    {t("cv.download")}
                  </DownloadLink>
                </div>
                <div className="mt-5">
                  <CvDocument cv={cv} language={language} />
                </div>
              </>
            ) : (
              <p className="p-6 text-ink-3">{t("cv.noFacts")}</p>
            );
          }}
        </QueryState>
      </section>
      <QueryState query={profile} loading={<Skeleton className="mt-8 h-80" />}>
        {(data) => (
          <div className="mt-12">
            <h2 className="text-xl font-semibold">{t("profile.cv.title")}</h2>
            <p className="mt-3 text-ink-3">{t("profile.cv.lead")}</p>
            {latestDocument(data) && (
              <p className="mt-7 text-sm text-ink-3">
                {t("profile.cv.current", {
                  name: documentName(latestDocument(data)!, t("onboarding.cv.yourAnswers")),
                  day: formatDay(latestDocument(data)!.createdAt, locale),
                })}
              </p>
            )}
            <CvUpload allowQuestions={false} onProcessed={() => void navigate({ to: "/profile" })} />
          </div>
        )}
      </QueryState>
    </div>
  );
}
