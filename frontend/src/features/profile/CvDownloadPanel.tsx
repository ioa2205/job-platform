import { Link } from "@tanstack/react-router";
import type { Fact } from "@/api/types";
import { buttonClass } from "@/components/buttonStyles";
import { Icon } from "@/components/Icon";
import { CvDesignThumbnail } from "@/features/applications/CvTemplatePicker";
import { DownloadLink } from "@/features/telegram/DownloadLink";
import { useI18n } from "@/i18n";
import { config } from "@/lib/config";

/** The profile's primary document action, available without loading or generating another preview. */
export function CvDownloadPanel({ facts }: { facts: Fact[] }) {
  const { t } = useI18n();
  const ready = facts.some((fact) => fact.status === "confirmed" && fact.kind !== "other");
  return (
    <section
      aria-labelledby="profile-cv-download"
      className="mb-8 grid min-w-0 gap-7 rounded-card bg-ink p-6 text-white sm:p-8 lg:grid-cols-[minmax(0,1fr)_21rem] lg:items-center lg:gap-10"
    >
      <div className="min-w-0">
        <p className="inline-flex items-center gap-2 text-sm font-medium text-lime">
          <Icon name="document" size={17} />
          {t("cv.fromProfile")}
        </p>
        <h2 id="profile-cv-download" className="mt-3 text-2xl leading-snug font-semibold sm:text-3xl">
          {t(ready ? "cvExports.cardTitle" : "cvExports.cardEmptyTitle")}
        </h2>
        <p className="mt-3 max-w-xl leading-relaxed text-white/75">{t(ready ? "cvExports.cardLead" : "cvExports.cardEmpty")}</p>
        {ready ? (
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <DownloadLink
              href={`${config.apiUrl}/api/v1/profile/cv.pdf?template=ats`}
              target="_blank"
              rel="noopener noreferrer"
              className={`${buttonClass({ variant: "lime", size: "lg" })} h-auto! min-h-13 max-w-full shrink py-3 leading-snug whitespace-normal!`}
            >
              <Icon name="download" />
              {t("cv.download")}
            </DownloadLink>
            <Link
              to="/profile/cv"
              className="inline-flex min-h-12 items-center gap-2 rounded-full px-2 font-semibold text-white hover:text-lime"
            >
              {t("cvExports.cardChoose")}
              <Icon name="arrowRight" size={17} />
            </Link>
          </div>
        ) : (
          <a
            href="#profile-facts"
            className={`${buttonClass({ variant: "lime" })} mt-5 h-auto! min-h-12 max-w-full py-3 whitespace-normal!`}
          >
            {t("cvExports.cardComplete")}
            <Icon name="arrowRight" />
          </a>
        )}
      </div>
      {ready && (
        <div className="min-w-0">
          <p className="mb-3 text-sm text-white/65">{t("cvExports.cardDesigns")}</p>
          <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
            {(["ats", "modern", "classic"] as const).map((template) => (
              <Link
                key={template}
                to="/profile/cv"
                search={{ template }}
                aria-label={t("cvExports.cardPreview", { design: t(`cvExports.${template}`) })}
                className="group min-w-0 rounded-panel bg-white/10 px-2 pt-3 pb-3 text-center transition-colors hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-lime sm:px-3"
              >
                <span className="flex h-[5.5rem] justify-center overflow-hidden [&>.cv-mini]:origin-top [&>.cv-mini]:scale-75">
                  <CvDesignThumbnail template={template} />
                </span>
                <span className="mt-2 block text-xs leading-snug font-semibold wrap-anywhere text-white/90 sm:text-sm">
                  {t(`cvExports.${template}`)}
                </span>
              </Link>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
