import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { CvDocument } from "@/features/applications/CvDocument";
import { CvTemplatePicker, type CvTemplate } from "@/features/applications/CvTemplatePicker";
import { profileCvOptions } from "@/features/profile/queries";
import { DownloadLink } from "@/features/telegram/DownloadLink";
import { buttonClass } from "@/components/buttonStyles";
import { config } from "@/lib/config";
import { QueryState, Skeleton } from "@/components/States";
import { Icon } from "@/components/Icon";
import { useI18n } from "@/i18n";
import { useDocumentTitle } from "@/lib/useDocumentTitle";

export const Route = createFileRoute("/_app/profile_/cv")({
  validateSearch: (search: Record<string, unknown>): { template?: CvTemplate } =>
    search.template === "ats" || search.template === "modern" || search.template === "classic" ? { template: search.template } : {},
  component: Page,
});
function Page() {
  const { t } = useI18n();
  const { template = "ats" } = Route.useSearch();
  const navigate = Route.useNavigate();
  const preview = useQuery(profileCvOptions);
  useDocumentTitle(t("cv.preview"));
  return (
    <div className="mx-auto max-w-4xl pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link to="/profile" className="inline-flex min-h-11 items-center font-semibold text-ink-2">
          {t("profile.back")}
        </Link>
        <Link to="/profile/update-cv" className={buttonClass({ variant: "quiet" })}>
          <Icon name="upload" />
          {t("cvUpdate.action")}
        </Link>
      </div>
      <h1 className="mt-4 font-display text-display-md font-medium lg:text-display-lg">{t("cv.preview")}</h1>
      <p className="mt-4 text-lg leading-relaxed text-ink-2">{t("cvExports.profileLead")}</p>
      <QueryState query={preview} loading={<Skeleton className="mt-7 h-80" />}>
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
              <section
                aria-label={t("cvExports.toolbar")}
                className="sticky top-[calc(0.75rem+var(--safe-top))] z-10 mt-7 flex flex-wrap items-center justify-between gap-3 rounded-panel bg-ink p-4 text-white shadow-soft sm:px-6"
              >
                <div className="hidden sm:block">
                  <p className="text-xs text-white/65">{t("cvExports.toolbar")}</p>
                  <p className="mt-1 font-semibold">{t(`cvExports.${template}`)} · PDF</p>
                </div>
                <DownloadLink
                  href={`${config.apiUrl}/api/v1/profile/cv.pdf?template=${template}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`${buttonClass({ variant: "lime", size: "lg" })} h-auto! min-h-13 w-full min-w-0 py-3 text-center leading-snug whitespace-normal! sm:w-auto`}
                >
                  <Icon name="download" />
                  {t("cvExports.download", { design: t(`cvExports.${template}`) })}
                </DownloadLink>
              </section>
              <section className="mt-5 rounded-card bg-surface p-5 sm:p-6">
                <CvTemplatePicker
                  value={template}
                  onChange={(next) => {
                    void navigate({ search: { template: next }, replace: true, resetScroll: false });
                  }}
                />
              </section>
              <div className="mt-6 rounded-card bg-surface p-3 sm:p-6">
                <CvDocument cv={cv} language={language} template={template} />
              </div>
            </>
          ) : (
            <div className="mt-7 rounded-card bg-surface p-6">
              <p className="text-ink-3">{t("cv.noFacts")}</p>
              <Link to="/profile" className={`${buttonClass()} mt-4`}>
                {t("cvExports.cardComplete")}
              </Link>
            </div>
          );
        }}
      </QueryState>
    </div>
  );
}
