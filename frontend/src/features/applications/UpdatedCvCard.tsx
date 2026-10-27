import { useState } from "react";
import type { Application } from "@/api/types";
import { Button } from "@/components/Button";
import { buttonClass } from "@/components/buttonStyles";
import { DownloadLink } from "@/features/telegram/DownloadLink";
import { useI18n } from "@/i18n";
import { errorMessage } from "@/lib/errorMessage";
import { useNow } from "@/lib/useNow";
import { CvPreview } from "./CvPreview";
import { CvTemplatePicker, type CvTemplate } from "./CvTemplatePicker";
import { cvHref } from "./links";
import { useRefreshCurrentCv } from "./queries";

export function UpdatedCvCard({ application }: { application: Application }) {
  const i18n = useI18n();
  const { t } = i18n;
  const refresh = useRefreshCurrentCv(application.id);
  const [template, setTemplate] = useState<CvTemplate>("ats");
  const updated = application.materials?.currentCv;
  const now = useNow(30_000);
  const pending = updated?.status === "preparing" && Date.parse(updated.requestedAt) > now - 15 * 60_000;
  const ready = updated?.status === "ready" && !!updated.cv && !application.currentCvChanged;
  return (
    <section className="rounded-card bg-surface p-6 sm:p-8">
      <h2 className="text-xl font-semibold">{t("cvExports.updatedTitle")}</h2>
      <p className="mt-2 max-w-2xl leading-relaxed text-ink-2">{t("cvExports.updatedLead")}</p>
      {ready ? (
        <>
          <p className="mt-4 text-sm font-semibold text-lime-ink" role="status">
            {t("cvExports.ready")}
          </p>
          <div className="mt-6">
            <CvTemplatePicker value={template} onChange={setTemplate} />
          </div>
          <div className="mt-5 flex flex-wrap gap-3">
            <DownloadLink
              href={`${cvHref(application.id)}?version=current&template=${template}`}
              target="_blank"
              rel="noopener noreferrer"
              className={buttonClass()}
            >
              {t("cvExports.download", { design: t(`cvExports.${template}`) })}
            </DownloadLink>
            <CvPreview cv={updated.cv!} language={application.language} template={template} updated />
          </div>
        </>
      ) : (
        <>
          {pending ? (
            <p className="mt-4 font-semibold" role="status">
              {t("cvExports.preparing")}
            </p>
          ) : (
            <>
              {(application.currentCvChanged || updated?.error === "profile_changed") && (
                <p className="mt-4 text-sm text-ink-2" role="status">
                  {t("cvExports.changed")}
                </p>
              )}
              {updated?.status === "failed" && updated.error !== "profile_changed" && (
                <p className="mt-4 text-sm text-danger" role="alert">
                  {t("cvExports.failed")}
                </p>
              )}
              <Button className="mt-5" busy={refresh.isPending} onClick={() => refresh.mutate()}>
                {t("cvExports.prepare")}
              </Button>
            </>
          )}
        </>
      )}
      {refresh.error && (
        <p role="alert" className="mt-3 text-sm text-danger">
          {errorMessage(i18n, refresh.error)}
        </p>
      )}
    </section>
  );
}
