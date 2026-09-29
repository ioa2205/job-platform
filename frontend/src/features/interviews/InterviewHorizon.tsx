import { DownloadLink } from "@/features/telegram/DownloadLink";
import type { Interview } from "@/api/types";
import { buttonClass } from "@/components/buttonStyles";
import { Icon } from "@/components/Icon";
import { useI18n, localeInfo } from "@/i18n";
import { config } from "@/lib/config";
import { dayLabel, formatTime } from "@/lib/dates";
import { useNow } from "@/lib/useNow";
import { practisedCount } from "./interviews";

export function InterviewHorizon({ interview, headingLevel = 1 }: { interview: Interview; headingLevel?: 1 | 2 }) {
  const Heading = headingLevel === 1 ? "h1" : "h2";
  const { t, locale } = useI18n();
  const now = useNow(60_000);
  const prep = interview.prep;
  const total = prep?.questions.length ?? 0;
  const practised = practisedCount(prep);
  const date = new Intl.DateTimeFormat(localeInfo[locale].tag, { weekday: "long", day: "numeric", month: "long" }).format(
    new Date(interview.startsAt),
  );
  return (
    <section className="on-night grid gap-8 rounded-horizon bg-night p-8 text-on-night lg:grid-cols-[1fr_1.7fr_0.8fr] lg:gap-12 lg:p-12">
      <div>
        <p className="font-semibold text-apricot">{dayLabel(interview.startsAt, now, locale, t)}</p>
        <p className="mt-2 font-display text-[4.5rem] leading-none text-apricot tabular-nums lg:text-[6rem]">
          {formatTime(interview.startsAt, locale)}
        </p>
        <p className="mt-3 text-on-night-2">{date}</p>
      </div>
      <div className="min-w-0">
        <Heading className="text-[2rem] leading-tight font-semibold wrap-break-word">
          {interview.company ? t("interviews.withCompany", { company: interview.company }) : interview.title}
        </Heading>
        <p className="mt-3 text-on-night-2">
          {interview.title} · {t(`interviews.format.${interview.format}`)} · {t("interviews.minutes", { count: interview.durationMinutes })}
        </p>
        {interview.contactName && <p className="mt-2 text-on-night-2">{t("interviews.withContact", { name: interview.contactName })}</p>}
        {interview.format === "in_person" && interview.location && <p className="mt-2 text-on-night-2">{interview.location}</p>}
        <div className="mt-6 flex flex-wrap gap-3">
          <DownloadLink
            className={buttonClass({ variant: "night" })}
            href={`${config.apiUrl}/api/v1/interviews/${interview.id}/calendar.ics`}
          >
            <Icon name="document" />
            {t("interviews.calendar")}
          </DownloadLink>
          {interview.meetingUrl && (
            <a className={buttonClass({ variant: "lime" })} href={interview.meetingUrl} target="_blank" rel="noopener noreferrer">
              {t("interviews.join")}
            </a>
          )}
        </div>
      </div>
      <div>
        <p className="text-on-night-2">{t("interviews.preparation")}</p>
        {prep ? (
          <>
            <p className="mt-2 font-display text-[2.75rem] leading-none tabular-nums">
              {practised} <span className="text-on-night-3">{t("interviews.of", { count: total })}</span>
            </p>
            <div className="mt-4 flex flex-wrap gap-1.5" aria-hidden="true">
              {prep.questions.map((question) => (
                <span key={question.id} className={`size-2.5 rounded-full ${question.practice.length ? "bg-lime" : "bg-white/20"}`} />
              ))}
            </div>
            <p className="mt-2 text-sm text-on-night-2">{t("interviews.practised")}</p>
          </>
        ) : (
          <p className="mt-4 text-on-night-2">{t("interviews.notPrepared")}</p>
        )}
      </div>
    </section>
  );
}
