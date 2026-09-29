import { Link } from "@tanstack/react-router";
import { buttonClass } from "@/components/buttonStyles";
import { Icon } from "@/components/Icon";
import { useI18n } from "@/i18n";

/**
 * Shown on every app page until setup is finished ("Finish later" leads here): the assistant can't
 * look for jobs without a confirmed CV and preferences, so the way back is always one tap away.
 */
export function SetupBanner() {
  const { t } = useI18n();
  return (
    <aside className="mb-6 flex flex-col gap-4 rounded-card bg-apricot-soft p-5 text-apricot-ink sm:flex-row sm:items-center sm:justify-between sm:p-6 lg:mb-8">
      <div>
        <p className="font-semibold text-ink">{t("onboarding.banner.title")}</p>
        <p className="mt-1 text-[0.9375rem]">{t("onboarding.banner.body")}</p>
      </div>
      <Link to="/onboarding" className={`${buttonClass()} group`}>
        {t("onboarding.banner.action")}
        <Icon name="arrowRight" className="text-lime transition-transform duration-300 ease-settle group-hover:translate-x-1" />
      </Link>
    </aside>
  );
}
