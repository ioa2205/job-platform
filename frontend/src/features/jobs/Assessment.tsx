import { Link } from "@tanstack/react-router";
import type { Match } from "@/api/types";
import { useI18n } from "@/i18n";

export function AssessmentView({
  assessment: a,
  details = false,
  night = false,
}: {
  assessment: Match["assessment"];
  details?: boolean;
  night?: boolean;
}) {
  const { t, tCode } = useI18n();
  if (!a) return null;
  const note = (n: { code: string; params?: Record<string, string | number> }) =>
    tCode("candidate.notes", n.code, n.params) ?? t("candidate.unknown");
  return (
    <section className="mt-4 space-y-3 text-sm" aria-label={t("candidate.evidence")}>
      <p className="font-semibold">
        {t(a.fit === "possible" ? "candidate.preliminary" : `candidate.${a.fit}`)} ·{" "}
        {t("candidate.confidence", { value: t(`candidate.${a.confidence}`) })}
      </p>
      <p>{a.reasons[0] ? note(a.reasons[0]) : t("candidate.noReason")}</p>
      {a.uncertainties[0] && <p className={night ? "text-apricot" : "text-apricot-ink"}>{note(a.uncertainties[0])}</p>}
      {a.conflicts.map((n, i) => (
        <p key={i} className="text-danger">
          {note(n)}
        </p>
      ))}
      <p>
        {t("candidate.next")}:{" "}
        {a.nextAction === "add_facts" ? (
          <Link to="/profile" className="relative z-10 inline-flex min-h-11 items-center font-semibold underline">
            {t("candidate.add_facts")}
          </Link>
        ) : (
          t(`candidate.${a.nextAction}`)
        )}{" "}
        · {t(`candidate.${a.readiness}`)}
      </p>
      {details && (
        <>
          <p className={night ? "text-on-night-2" : "text-ink-3"}>{t("candidate.confidenceHelp")}</p>
          <h3 className="font-semibold">{t("candidate.evidence")}</h3>
          {a.evidence.map((e, i) => (
            <dl key={i} className="rounded-panel bg-canvas p-4 text-ink">
              <dt className="font-semibold">{t("candidate.candidateFact")}</dt>
              <dd className="mt-1 wrap-anywhere whitespace-pre-wrap">{e.candidateText}</dd>
              <dt className="mt-3 font-semibold">{t("candidate.vacancyEvidence")}</dt>
              <dd className="mt-1 wrap-anywhere whitespace-pre-wrap">{e.vacancyText}</dd>
            </dl>
          ))}
          <h3 className="font-semibold">{t("candidate.unknown")}</h3>
          <ul className="list-inside list-disc space-y-2">
            {a.uncertainties.map((n, i) => (
              <li key={i}>{note(n)}</li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
