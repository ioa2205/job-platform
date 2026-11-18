import { useQuery } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/Button";
import { Icon } from "@/components/Icon";
import { formatSalary, placeLine } from "@/features/jobs/format";
import { useI18n } from "@/i18n";
import { announce } from "@/lib/announce";
import { config } from "@/lib/config";
import { formatDate } from "@/lib/dates";
import { errorMessage } from "@/lib/errorMessage";
import { claimableQueryOptions, claimNoteKey, useClaimVacancy, type Claimable } from "./claims";

/** Pay, place and where it was found, as one quiet line. */
function detailLine(item: Claimable, i18n: ReturnType<typeof useI18n>): string {
  const { t, locale } = i18n;
  const pay = formatSalary(item, i18n);
  const salary = pay ? [pay.amount, pay.period].filter(Boolean).join(" ") : null;
  return [
    item.company,
    placeLine(item, t) || null,
    salary ?? (item.salaryNegotiable ? t("money.negotiable") : null),
    ...item.sources.map((s) => t(`employer.claims.source.${s}`)),
    t("employer.claims.collected", { date: formatDate(item.firstSeenAt, locale, { day: "numeric", month: "long" }) }),
  ]
    .filter(Boolean)
    .join(" · ");
}

function ClaimRow({ companyId, item }: { companyId: string; item: Claimable }) {
  const i18n = useI18n();
  const { t } = i18n;
  const id = useId();
  const [confirming, setConfirming] = useState(false);
  const claim = useClaimVacancy(companyId);
  const row = useRef<HTMLDivElement>(null);
  const group = useRef<HTMLDivElement>(null);
  const backToClaim = useRef(false);
  // The Claim button that opened the question goes away, so focus moves into the question and back again on Cancel.
  useEffect(() => {
    if (confirming) group.current?.focus();
    else if (backToClaim.current) {
      backToClaim.current = false;
      row.current?.querySelector("button")?.focus();
    }
  }, [confirming]);
  return (
    <li className="rounded-card bg-surface p-5 sm:p-6">
      <div ref={row} className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-start sm:gap-6">
        <div className="min-w-0 flex-1">
          <p id={`${id}-title`} className="text-lg font-semibold wrap-break-word">
            {item.title}
          </p>
          <p className="mt-1 text-[0.9375rem] wrap-break-word text-ink-2">{detailLine(item, i18n)}</p>
          <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-lime-soft px-3 py-1 text-sm text-lime-ink">
            <Icon name="check" size={16} aria-hidden="true" />
            {t(`employer.claims.proof.${item.proof}`)}
          </p>
        </div>
        {!confirming && (
          <Button variant="secondary" className="self-start" aria-describedby={`${id}-title`} onClick={() => setConfirming(true)}>
            {t("employer.claims.claim")}
          </Button>
        )}
      </div>
      {confirming && (
        <div
          ref={group}
          role="group"
          tabIndex={-1}
          aria-labelledby={`${id}-confirm`}
          className="mt-4 rounded-tile bg-canvas p-4 outline-none sm:p-5"
        >
          <p id={`${id}-confirm`} className="font-semibold wrap-break-word">
            {t("employer.claims.claimTitle", { title: item.title })}
          </p>
          <p className="mt-1 text-[0.9375rem] leading-relaxed text-ink-2">{t("employer.claims.claimBody", { app: config.appName })}</p>
          {claim.error && (
            <p role="alert" className="mt-3 text-[0.9375rem] text-danger">
              {errorMessage(i18n, claim.error)}
            </p>
          )}
          <div className="mt-4 flex flex-wrap gap-3">
            <Button
              busy={claim.isPending}
              onClick={() =>
                claim.mutate(item.vacancyId, { onSuccess: () => announce(t("employer.claims.claimed", { title: item.title })) })
              }
            >
              {t("employer.claims.claim")}
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                backToClaim.current = true;
                setConfirming(false);
              }}
            >
              {t("employer.claims.cancel")}
            </Button>
          </div>
        </div>
      )}
    </li>
  );
}

/**
 * The lime note on Vacancies (EMPLOYER_ADMIN_PLAN.md M8): collected vacancies that name a member's Telegram or phone,
 * opening a list with Claim. Shown only to a verified company that is not suspended, and only when there is something.
 */
export function ClaimNote({ companyId }: { companyId: string }) {
  const i18n = useI18n();
  const { t } = i18n;
  const id = useId();
  const [open, setOpen] = useState(false);
  const claimable = useQuery(claimableQueryOptions(companyId));
  const items = claimable.data ?? [];
  if (!items.length) return null;
  return (
    <section aria-labelledby={`${id}-title`} className="mt-10 rounded-card bg-lime-soft p-5 sm:p-7">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
        <div className="min-w-0">
          <h2 id={`${id}-title`} className="flex items-start gap-2 font-semibold">
            <span className="mt-2 size-2 shrink-0 rounded-full bg-lime" aria-hidden="true" />
            <span className="min-w-0 wrap-break-word">{t(claimNoteKey(items), { count: items.length })}</span>
          </h2>
          <p className="mt-1 max-w-2xl text-[0.9375rem] leading-relaxed text-lime-ink">{t("employer.claims.body")}</p>
        </div>
        <Button
          variant="secondary"
          className="self-start"
          aria-expanded={open}
          aria-controls={`${id}-list`}
          onClick={() => setOpen((v) => !v)}
        >
          {t(open ? "employer.claims.hide" : "employer.claims.show")}
          <Icon name="chevronRight" size={18} className={open ? "-rotate-90" : "rotate-90"} aria-hidden="true" />
        </Button>
      </div>
      {open && (
        <div id={`${id}-list`} className="mt-5">
          <h3 className="sr-only">{t("employer.claims.listTitle")}</h3>
          <ul className="space-y-3">
            {items.map((item) => (
              <ClaimRow key={item.vacancyId} companyId={companyId} item={item} />
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
