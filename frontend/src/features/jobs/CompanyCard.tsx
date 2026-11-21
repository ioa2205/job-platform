import { Link } from "@tanstack/react-router";
import type { VacancyDetail } from "@/api/types";
import { Icon } from "@/components/Icon";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/cn";
import { config } from "@/lib/config";
import { formatDate } from "@/lib/dates";
import { apiImageUrl } from "@/features/employer/brand";
import { telegramUrl, websiteUrl } from "./company-links";

export type CompanyCardData = NonNullable<VacancyDetail["companyCard"]>;

/** A readable host for the link text: "oilamarket.uz", not the whole address. */
function host(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/**
 * Who is behind a vacancy the employer posted on the platform (EMPLOYER_ADMIN_PLAN.md M7). The verified mark appears
 * only for a company an admin checked, with a line on what was checked; the reply time only when the API has enough
 * answered applications to say it (it sends null otherwise). Employer text is rendered as text. HIRING_PLAN.md H11:
 * a verified company's logo, its answer rate (from 10 countable applicants) and a link to its public page.
 */
export function CompanyCard({ card, className }: { card: CompanyCardData; className?: string }) {
  const { t, locale } = useI18n();
  const app = config.appName;
  const website = websiteUrl(card.website);
  const telegram = telegramUrl(card.telegram);
  const kind = card.kind === "agency" || card.kind === "individual" ? t(`trust.card.kind.${card.kind}`) : null;
  const facts = [
    card.size && t("trust.card.size", { size: card.size }),
    card.city,
    t("trust.card.since", { app, date: formatDate(card.since, locale, { month: "long", year: "numeric" }) }),
  ].filter(Boolean);
  return (
    <section aria-labelledby="company-card-title" className={cn("rounded-card bg-surface p-6 sm:p-8", className)}>
      <h2 id="company-card-title" className="text-[0.9375rem] font-medium text-ink-3">
        {t("trust.card.title")}
      </h2>
      <div className="mt-3 flex items-center gap-3">
        {card.logoUrl && (
          <img
            src={apiImageUrl(card.logoUrl)}
            alt={t("brand.images.logoAlt", { company: card.name })}
            width={48}
            height={48}
            className="size-12 shrink-0 rounded-tile bg-canvas object-contain"
          />
        )}
        <p className="min-w-0 text-lg font-semibold wrap-break-word">{card.name}</p>
      </div>
      {kind && <p className="mt-1 text-[0.9375rem] text-ink-2">{kind}</p>}
      {card.verified ? (
        <div className="mt-4 rounded-panel bg-lime-soft p-4 text-lime-ink">
          <p className="inline-flex items-center gap-2 font-semibold">
            <Icon name="check" size={18} />
            {t("trust.card.verified")}
          </p>
          <p className="mt-1 text-[0.9375rem] leading-relaxed">{t("trust.card.verifiedBody", { app })}</p>
        </div>
      ) : (
        <p className="mt-4 rounded-panel bg-canvas p-4 text-[0.9375rem] leading-relaxed text-ink-2">
          {t("trust.card.unverified", { app })}
        </p>
      )}
      {card.answerRate !== null && (
        <p className="mt-4 flex flex-col gap-0.5 rounded-panel bg-apricot-soft px-4 py-3 text-apricot-ink" data-testid="answer-rate">
          <span className="inline-flex items-center gap-2 text-[0.9375rem] font-semibold">
            <Icon name="message" size={16} />
            {t("brand.card.answerRate", { count: card.answerRate })}
          </span>
          <span className="text-sm">{t("brand.card.answerRateNote", { app })}</span>
        </p>
      )}
      {card.replyDays !== null && (
        <p className="mt-4 inline-flex items-center gap-2 rounded-full bg-apricot-soft px-4 py-2 text-[0.9375rem] font-medium text-apricot-ink">
          <Icon name="message" size={16} />
          {card.replyDays === 0 ? t("trust.card.replyFast") : t("trust.card.reply", { count: card.replyDays })}
        </p>
      )}
      {card.about && <p className="mt-4 leading-relaxed wrap-break-word whitespace-pre-line text-ink-2">{card.about}</p>}
      <ul className="mt-4 flex flex-wrap gap-2">
        {facts.map((fact, index) => (
          <li key={index} className="rounded-full bg-canvas px-3 py-1.5 text-sm text-ink-2">
            {fact}
          </li>
        ))}
      </ul>
      {(website || telegram || card.slug) && (
        <div className="mt-4 flex flex-wrap gap-x-6 gap-y-1">
          {card.slug && (
            <Link to="/c/$slug" params={{ slug: card.slug }} className="inline-flex min-h-11 items-center gap-2 font-semibold">
              <Icon name="briefcase" />
              {t("brand.card.companyPage")}
            </Link>
          )}
          {website && (
            <a
              href={website}
              target="_blank"
              rel="noopener noreferrer nofollow"
              className="inline-flex min-h-11 max-w-full items-center gap-2 font-semibold"
            >
              <span className="sr-only">{t("trust.card.website")}: </span>
              <span className="truncate">{host(website)}</span>
              <Icon name="external" />
            </a>
          )}
          {telegram && (
            <a
              href={telegram}
              target="_blank"
              rel="noopener noreferrer nofollow"
              className="inline-flex min-h-11 items-center gap-2 font-semibold"
            >
              <Icon name="telegram" />
              <span className="sr-only">{t("trust.card.telegram")}: </span>
              {card.telegram}
            </a>
          )}
        </div>
      )}
    </section>
  );
}
