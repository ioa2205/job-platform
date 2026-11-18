import { useId, useState, type FormEvent } from "react";
import { isApiError } from "@/api/errors";
import { Button } from "@/components/Button";
import { useI18n } from "@/i18n";
import { announce } from "@/lib/announce";
import { cn } from "@/lib/cn";
import { formatDate } from "@/lib/dates";
import { errorMessage } from "@/lib/errorMessage";
import { Field, fieldClass } from "./CompanyForm";
import { useRequestVerification } from "./queries";
import { isValidStir, stirDigits } from "./stir";
import type { Company } from "./types";

const stateTone: Record<Company["verification"], string> = {
  verified: "bg-lime-soft text-lime-ink",
  pending: "bg-apricot-soft text-apricot-ink",
  unverified: "bg-surface text-ink-2",
  rejected: "bg-surface text-ink-2",
};

/** The request for the verified mark; on the Company page and in a new company's setup (`/employer/welcome`). */
export function RequestForm({ company }: { company: Company }) {
  const i18n = useI18n();
  const { t } = i18n;
  const id = useId();
  const request = useRequestVerification(company.id);
  const previous = company.verificationRequest;
  const [legalName, setLegalName] = useState(previous?.legalName ?? "");
  const [stir, setStir] = useState(previous?.stir ?? "");
  const [proof, setProof] = useState(previous?.proof ?? "");
  const stirInvalid = stir.trim() !== "" && !isValidStir(stir);
  const ready = legalName.trim().length >= 2 && isValidStir(stir) && proof.trim().length >= 5;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!ready) return;
    request.mutate(
      { legalName: legalName.trim(), stir: stirDigits(stir), proof: proof.trim() },
      { onSuccess: () => announce(t("employer.verify.sent")) },
    );
  }

  // Two codes mean something specific here; everything else uses the shared wording.
  const error = request.isError
    ? isApiError(request.error) && request.error.code === "rate_limited"
      ? t("employer.verify.errorLimit")
      : isApiError(request.error) && request.error.code === "invalid_transition"
        ? t("employer.verify.errorState")
        : errorMessage(i18n, request.error)
    : null;

  return (
    <form onSubmit={submit} className="min-w-0 space-y-5 rounded-card bg-surface p-5 sm:p-8">
      <h3 className="text-base font-semibold">
        {t(company.verification === "rejected" ? "employer.verify.again" : "employer.verify.ask")}
      </h3>
      <fieldset disabled={request.isPending} className="min-w-0 space-y-5">
        <Field id={`${id}-legal`} label={t("employer.verify.legalName")} help={t("employer.verify.legalNameHelp")}>
          <input
            id={`${id}-legal`}
            value={legalName}
            onChange={(e) => setLegalName(e.target.value)}
            required
            minLength={2}
            maxLength={200}
            autoComplete="organization"
            aria-describedby={`${id}-legal-help`}
            className={fieldClass}
          />
        </Field>
        <Field id={`${id}-stir`} label={t("employer.verify.stir")} help={t("employer.verify.stirHelp")}>
          <input
            id={`${id}-stir`}
            value={stir}
            onChange={(e) => setStir(e.target.value)}
            required
            inputMode="numeric"
            maxLength={20}
            aria-invalid={stirInvalid || undefined}
            aria-describedby={`${id}-stir-help`}
            className={cn(fieldClass, "tabular-nums")}
          />
        </Field>
        <Field id={`${id}-proof`} label={t("employer.verify.proof")} help={t("employer.verify.proofHelp")}>
          <textarea
            id={`${id}-proof`}
            value={proof}
            onChange={(e) => setProof(e.target.value)}
            required
            minLength={5}
            maxLength={500}
            rows={3}
            aria-describedby={`${id}-proof-help`}
            className={cn(fieldClass, "h-auto py-3 leading-relaxed")}
          />
        </Field>
      </fieldset>
      <div className="flex flex-wrap items-center gap-4">
        <Button type="submit" busy={request.isPending} disabled={!ready}>
          {t("employer.verify.submit")}
        </Button>
        {error && (
          <p role="alert" className="text-[0.9375rem] text-danger">
            {error}
          </p>
        )}
      </div>
    </form>
  );
}

/** Verification on the Company page: what it means, the current state, and the request form for owners. */
export function VerificationPanel({ company }: { company: Company }) {
  const { t, tCode, locale } = useI18n();
  const day = (iso: string) => formatDate(new Date(iso), locale, { day: "numeric", month: "long", year: "numeric" });
  const reason =
    company.verification === "rejected" && company.reviewReason
      ? (tCode("employer.verify.reasons", company.reviewReason) ?? t("employer.verify.reasonOther"))
      : null;
  const canAsk =
    company.role === "owner" && !company.suspended && (company.verification === "unverified" || company.verification === "rejected");

  return (
    <section id="verification" aria-labelledby="verification-title" className="scroll-mt-24 space-y-4">
      <h2 id="verification-title" className="text-xl font-semibold">
        {t("employer.company.verification")}
      </h2>
      <p className="text-[0.9375rem] leading-relaxed text-ink-2">{t("employer.verify.intro")}</p>
      <div className={cn("space-y-2 rounded-card p-5 text-[0.9375rem] leading-relaxed sm:p-8", stateTone[company.verification])}>
        <p className="font-semibold">{t(`employer.company.verificationState.${company.verification}`)}</p>
        {company.verification === "verified" && company.verifiedAt && (
          <p>{t("employer.verify.verifiedOn", { date: day(company.verifiedAt) })}</p>
        )}
        {company.verification === "pending" && company.verificationRequest && (
          <p>{t("employer.verify.sentOn", { date: day(company.verificationRequest.requestedAt) })}</p>
        )}
        {reason && <p>{t("employer.verify.reason", { reason })}</p>}
      </div>
      {canAsk && <RequestForm company={company} />}
      {!canAsk && company.role !== "owner" && company.verification !== "verified" && company.verification !== "pending" && (
        <p className="text-[0.9375rem] text-ink-3">{t("employer.verify.ownerOnly")}</p>
      )}
    </section>
  );
}
