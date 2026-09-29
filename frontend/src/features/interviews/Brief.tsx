import type { Interview } from "@/api/types";
import { Button } from "@/components/Button";
import { useI18n } from "@/i18n";
import { errorMessage } from "@/lib/errorMessage";
import { ConfirmAction } from "./ConfirmAction";
import { usePrepareInterview } from "./queries";

export function Brief({ interview }: { interview: Interview }) {
  const i18n = useI18n();
  const { t } = i18n;
  const prepare = usePrepareInterview(interview.id);
  const prep = interview.prep;
  return (
    <section>
      <h2 className="mb-5 text-[0.9375rem] font-semibold text-ink-3">{t("interviews.brief.title")}</h2>
      {!prep ? (
        <div className="rounded-card bg-surface p-6 sm:p-8">
          <p className="text-lg">{t("interviews.brief.none")}</p>
          <Button className="mt-5" busy={prepare.isPending} disabled={interview.status === "cancelled"} onClick={() => prepare.mutate()}>
            {t("interviews.brief.prepare")}
          </Button>
          {prepare.isPending && (
            <p role="status" className="mt-3 text-sm text-ink-3">
              {t("interviews.brief.reading")}
            </p>
          )}
          {prepare.error && (
            <p role="alert" className="mt-3 text-sm text-danger">
              {errorMessage(i18n, prepare.error)}
            </p>
          )}
        </div>
      ) : (
        <div className="space-y-6">
          {prep.brief.role.length > 0 && (
            <div>
              <h3 className="mb-2 text-sm font-semibold text-ink-3">{t("interviews.brief.role")}</h3>
              {prep.brief.role.map((text, index) => (
                <p key={index} className="mb-3 text-lg leading-relaxed">
                  {text}
                </p>
              ))}
            </div>
          )}
          {prep.brief.company.length > 0 && (
            <div>
              <h3 className="mb-2 text-sm font-semibold text-ink-3">{t("interviews.brief.company")}</h3>
              {prep.brief.company.map((text, index) => (
                <p key={index} className="mb-3 text-lg leading-relaxed">
                  {text}
                </p>
              ))}
            </div>
          )}
          {prep.brief.sources.length > 0 && (
            <div>
              <h3 className="mb-2 text-sm font-semibold text-ink-3">{t("interviews.brief.sources")}</h3>
              <ul className="space-y-2 text-sm text-ink-2">
                {prep.brief.sources.map((source, index) => (
                  <li key={index}>
                    {source.url ? (
                      <a className="underline" href={source.url} target="_blank" rel="noopener noreferrer">
                        {source.label}
                      </a>
                    ) : (
                      source.label
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <p className="text-sm text-ink-3">{t("interviews.brief.caveat")}</p>
          {interview.status !== "cancelled" && (
            <ConfirmAction
              trigger={
                <Button variant="quiet" busy={prepare.isPending}>
                  {t("interviews.brief.again")}
                </Button>
              }
              title={t("interviews.brief.againTitle")}
              body={t("interviews.brief.againBody")}
              action={t("interviews.brief.again")}
              onConfirm={() => prepare.mutate()}
              busy={prepare.isPending}
            />
          )}
          {prepare.isPending && (
            <p role="status" className="text-sm text-ink-3">
              {t("interviews.brief.reading")}
            </p>
          )}
          {prepare.error && (
            <p role="alert" className="text-sm text-danger">
              {errorMessage(i18n, prepare.error)}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
