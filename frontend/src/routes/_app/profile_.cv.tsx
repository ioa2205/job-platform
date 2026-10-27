import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CvDocument } from "@/features/applications/CvDocument";
import { CvTemplatePicker, type CvTemplate } from "@/features/applications/CvTemplatePicker";
import { profileCvOptions } from "@/features/profile/queries";
import { DownloadLink } from "@/features/telegram/DownloadLink";
import { buttonClass } from "@/components/buttonStyles";
import { config } from "@/lib/config";
import { QueryState, Skeleton } from "@/components/States";
import { Icon } from "@/components/Icon";
import { documentName } from "@/features/onboarding/cvFile";
import { latestDocument, useProfile } from "@/features/onboarding/queries";
import { useI18n } from "@/i18n";
import { formatDay } from "@/lib/dates";
import { useDocumentTitle } from "@/lib/useDocumentTitle";

export const Route = createFileRoute("/_app/profile_/cv")({ component: Page });
function Page() {
  const { t, locale } = useI18n();
  const profile = useProfile();
  const preview = useQuery(profileCvOptions);
  const [template, setTemplate] = useState<CvTemplate>("ats");
  useDocumentTitle(t("cv.preview"));
  return (
    <div className="mx-auto max-w-4xl pt-4">
      <Link to="/profile" className="inline-flex min-h-11 items-center font-semibold text-ink-2">
        {t("profile.back")}
      </Link>
      <h1 className="mt-4 font-display text-display-md font-medium lg:text-display-lg">{t("cv.preview")}</h1>
      <p className="mt-4 text-lg leading-relaxed text-ink-2">{t("cvExports.profileLead")}</p>
      <section className="mt-7 flex flex-wrap items-center justify-between gap-4 rounded-card bg-lime-soft p-5 sm:p-6">
        <div className="min-w-0 flex-1 basis-56">
          <h2 className="font-semibold">{t("cvUpdate.action")}</h2>
          <p className="mt-2 text-sm leading-relaxed text-ink-2">{t("cvUpdate.lead")}</p>
          {profile.data && latestDocument(profile.data) && (
            <p className="mt-2 text-sm wrap-anywhere text-ink-3">
              {t("cvUpdate.currentFile", {
                name: documentName(latestDocument(profile.data)!, t("onboarding.cv.yourAnswers")),
                day: formatDay(latestDocument(profile.data)!.createdAt, locale),
              })}
            </p>
          )}
        </div>
        <Link to="/profile/update-cv" className={buttonClass()}>
          <Icon name="upload" />
          {t("cvUpdate.action")}
        </Link>
      </section>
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
                <div className="p-3 sm:p-0">
                  <CvTemplatePicker value={template} onChange={setTemplate} />
                </div>
                <div className="mt-5 flex justify-end px-3 pt-3">
                  <DownloadLink
                    href={`${config.apiUrl}/api/v1/profile/cv.pdf?template=${template}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={buttonClass({ variant: "primary" })}
                  >
                    <Icon name="download" />
                    {t("cvExports.download", { design: t(`cvExports.${template}`) })}
                  </DownloadLink>
                </div>
                <div className="mt-5">
                  <CvDocument cv={cv} language={language} template={template} />
                </div>
              </>
            ) : (
              <p className="p-6 text-ink-3">{t("cv.noFacts")}</p>
            );
          }}
        </QueryState>
      </section>
    </div>
  );
}
