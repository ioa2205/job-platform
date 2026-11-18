import { useId } from "react";
import { Button } from "@/components/Button";
import { buttonClass } from "@/components/buttonStyles";
import { Icon } from "@/components/Icon";
import { useI18n } from "@/i18n";
import { announce } from "@/lib/announce";
import { cn } from "@/lib/cn";
import { config } from "@/lib/config";
import { useEmployerPublic } from "./queries";
import { publicVacancyUrl, telegramShareUrl } from "./share";

/**
 * "Copy link" and "Share in Telegram" for a live posting (EMPLOYER_ADMIN_PLAN.md M7), so employers put the link in
 * the channel posts they already write and applications arrive in their inbox. In the admins' preview the link opens
 * for admin accounts only, so the card says so and offers no Telegram share.
 */
export function SharePosting({ vacancyId, title }: { vacancyId: string; title: string }) {
  const { t } = useI18n();
  const id = useId();
  const open = useEmployerPublic();
  const url = publicVacancyUrl(vacancyId);
  const share = telegramShareUrl(url, t("employer.share.text", { title, app: config.appName }));

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      announce(t("employer.share.copied"));
    } catch {
      (document.getElementById(`${id}-link`) as HTMLInputElement | null)?.select();
    }
  }

  return (
    <section aria-labelledby={`${id}-title`} className="rounded-card bg-lime-soft p-5 sm:p-7">
      <h2 id={`${id}-title`} className="font-semibold">
        {t("employer.share.title")}
      </h2>
      <p className="mt-1 text-[0.9375rem] leading-relaxed text-lime-ink">{t(open ? "employer.share.body" : "employer.share.preview")}</p>
      <label htmlFor={`${id}-link`} className="sr-only">
        {t("employer.share.linkLabel")}
      </label>
      <input
        id={`${id}-link`}
        readOnly
        value={url}
        onFocus={(e) => e.currentTarget.select()}
        className="mt-4 h-11 w-full min-w-0 rounded-tile bg-surface px-3 text-sm text-ink-2"
      />
      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="secondary" onClick={() => void copy()}>
          <Icon name="document" size={18} />
          {t("employer.share.copy")}
        </Button>
        {open && (
          <a href={share} target="_blank" rel="noopener noreferrer" className={cn(buttonClass({ variant: "secondary" }))}>
            <Icon name="telegram" size={18} />
            {t("employer.share.telegram")}
          </a>
        )}
      </div>
    </section>
  );
}
