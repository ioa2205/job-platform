import { Link } from "@tanstack/react-router";
import { Wordmark } from "@/components/Wordmark";
import { pageGutter } from "@/features/layout/TopBar";
import { LanguageMenu } from "@/features/layout/LanguageMenu";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/cn";
import { config } from "@/lib/config";
import { useDocumentTitle } from "@/lib/useDocumentTitle";

/**
 * Privacy policy and terms of use. The texts come from the owner (legal review); until then the page
 * says so rather than showing placeholder law.
 */
export function LegalPage({ doc }: { doc: "privacy" | "terms" }) {
  const { t } = useI18n();
  const title = t(`legal.${doc}`);
  useDocumentTitle(title);
  return (
    <div className="min-h-dvh">
      <header className={cn("mx-auto flex h-16 max-w-[90rem] items-center justify-between lg:h-24", pageGutter)}>
        <Link to="/" aria-label={t("app.home", { app: config.appName })}>
          <Wordmark className="text-[1.625rem]" />
        </Link>
        <LanguageMenu />
      </header>
      <main id="main" className={cn("mx-auto max-w-[90rem] pt-10 pb-24 lg:pt-20", pageGutter)}>
        <div className="max-w-2xl animate-fade-in">
          <h1 className="font-display text-display-md font-medium lg:text-display-xl">{title}</h1>
          <p className="mt-6 text-lg leading-relaxed text-ink-2">{t("candidate.ownerMissing")}</p>
          {doc === "privacy" && (
            <>
              <section className="mt-8 rounded-card bg-surface p-6">
                <h2 className="text-xl font-semibold">{t("candidate.privacyTitle")}</h2>
                <p className="mt-3 leading-relaxed text-ink-2">{t("candidate.privacyBody")}</p>
                <p className="mt-3 leading-relaxed text-ink-2">{t("candidate.privacyControls")}</p>
              </section>
              <section className="mt-10 rounded-card bg-surface p-6">
                <h2 className="text-xl font-semibold">{t("admin.privacyTitle")}</h2>
                <p className="mt-3 leading-relaxed text-ink-2">{t("admin.privacyBody")}</p>
              </section>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
