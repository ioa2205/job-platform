import { useI18n } from "@/i18n";
import { useDocumentTitle } from "@/lib/useDocumentTitle";
import { Closing, LandingFooter, Questions } from "./Closing";
import { ControlSection } from "./ControlSection";
import { DayStory } from "./DayStory";
import { Hero } from "./Hero";
import { HiringBand } from "./HiringBand";
import { LocalSection } from "./LocalSection";
import { PublicJobs } from "./PublicJobs";

/**
 * The public home page (D09 L01/L02, with the motion of L04): night hero, a day with the assistant,
 * how hiring works here, the levels of control, a pointer for employers, questions, and the morning message.
 */
export function Landing() {
  const { t } = useI18n();
  useDocumentTitle(t("landing.hero.title"));
  return (
    // Clip, not hide: the tilted cards may poke past the edge, and the story panel must stay sticky.
    <div className="overflow-x-clip">
      <a
        href="#main"
        className="fixed top-3 left-3 z-50 -translate-y-24 rounded-full bg-lime px-5 py-3 font-semibold text-ink transition-transform focus-visible:translate-y-0"
      >
        {t("a11y.skipToContent")}
      </a>
      <Hero />
      <main id="main" tabIndex={-1} className="outline-none">
        <PublicJobs />
        <DayStory />
        <LocalSection />
        <ControlSection />
        <HiringBand />
        <Questions />
        <Closing />
      </main>
      <LandingFooter />
    </div>
  );
}
