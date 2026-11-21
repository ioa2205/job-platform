/**
 * Telegram delivery channel: renders each notification as a bot message with the right buttons.
 * Candidates without a linked Telegram account are skipped (they still see the notification in the app).
 */
import { and, eq, inArray } from "drizzle-orm";
import { InlineKeyboard } from "grammy";
import { config } from "../../config.js";
import { db } from "../../db/client.js";
import { applications, matches, vacancies, type Locale } from "../../db/schema.js";
import { t } from "../../i18n.js";
import { openButton, sendCard } from "../employers/applicant-cards.js";
import { waitingNames } from "../employers/brief.js";
import { outcomeMessage, reminderMessage } from "../employers/interview-messages.js";
import { applicantName } from "../employers/interviews.js";
import { telegramAllowed } from "../employers/member-settings.js";
import type { DeliveryChannel } from "./service.js";
import { botApi, escapeHtml, matchKeyboard, sourceUrl, vacancyCard } from "./telegram.js";
import { isEmployerKind, type Notification } from "./types.js";

type Send = { text: string; keyboard?: InlineKeyboard };

export function jobLabel(title: string, company: string | null): string {
  return company ? `${title} — ${company}` : title;
}

export function localTime(iso: string, timeZone = config.TIMEZONE): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));
}

/** 17.11.2026 — the same in every language, so no month names need translating. */
export function localDate(iso: string, timeZone = config.TIMEZONE): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone, day: "2-digit", month: "2-digit", year: "numeric" })
    .format(new Date(iso))
    .replace(/\//g, ".");
}

function appLink(locale: Locale, path: string, label = t(locale, "open_app")): InlineKeyboard | undefined {
  if (!config.WEB_APP_URL.startsWith("https://")) return undefined;
  return new InlineKeyboard().url(label, `${config.WEB_APP_URL}${path}`);
}

/** Messages for everything except match cards, which need the full vacancy. */
export function renderText(locale: Locale, n: Notification): Send | null {
  switch (n.kind) {
    case "application_scheduled":
      return {
        text: t(locale, n.origin === "autopilot" ? "scheduled_note_autopilot" : "scheduled_note", {
          job: jobLabel(n.title, n.company),
          time: localTime(n.sendAt),
        }),
        keyboard: new InlineKeyboard().text(`↩ ${t(locale, "undo")}`, `u:${n.applicationId}`),
      };
    case "application_sent":
      return { text: t(locale, n.test ? "sent_note_test" : "sent_note", { job: jobLabel(n.title, n.company) }) };
    case "application_failed":
      return {
        text: t(locale, n.code === "unconfirmed" ? "unconfirmed_note" : "failed_note", { job: jobLabel(n.title, n.company) }),
        keyboard: appLink(locale, `/applications/${n.applicationId}`),
      };
    case "application_needs_you":
      return {
        text: t(locale, "needs_you_note", {
          job: jobLabel(n.title, n.company),
          reasons: n.reasons.map((r) => t(locale, `needs.${r}`)).join("; "),
        }),
        keyboard: appLink(locale, `/applications/${n.applicationId}`),
      };
    case "application_answers_needed":
      return {
        text: t(locale, n.count === 1 ? "answers_needed_one" : "answers_needed_many", {
          job: jobLabel(n.title, n.company),
          count: n.count,
        }),
        keyboard: appLink(locale, `/applications/${n.applicationId}`),
      };
    case "channel_degraded":
      return { text: t(locale, "degraded_note", { channel: t(locale, `channel_${n.channel}`) }) };
    case "mailbox_disconnected":
      return { text: t(locale, "mailbox_note", { provider: t(locale, `provider_${n.provider}`) }), keyboard: appLink(locale, "/settings") };
    case "follow_up_due":
      return {
        text: t(locale, "followup_note", { job: jobLabel(n.title, n.company), days: n.days }),
        keyboard: new InlineKeyboard()
          .text(t(locale, "fu_responded"), `f:${n.applicationId}:responded`)
          .text(t(locale, "fu_interview"), `f:${n.applicationId}:interview`)
          .row()
          .text(t(locale, "fu_rejected"), `f:${n.applicationId}:rejected`)
          .text(t(locale, "fu_waiting"), `f:${n.applicationId}:waiting`),
      };
    case "interview_reminder":
      return {
        text: t(locale, n.when === "day_before" ? "interview_note_day" : "interview_note_soon", {
          job: jobLabel(n.title, n.company),
          time: localTime(n.startsAt),
        }),
        keyboard: appLink(locale, `/interviews/${n.interviewId}`),
      };
    case "weekly_report":
      return { text: t(locale, "weekly_note", n) };
    case "employer_company_reviewed":
      return {
        text: t(locale, `company_${n.verification}_note`, {
          company: n.companyName,
          reason: n.reason ? t(locale, `company_reason.${n.reason}`) : "",
        }),
        keyboard: appLink(locale, "/employer/company"),
      };
    case "admin_review_needed":
      return {
        text: t(locale, `admin_review_${n.queue}`),
        keyboard: appLink(locale, `/admin?tab=${n.queue === "company" ? "employers" : "moderation"}`),
      };
    case "employer_posting_reviewed":
      return {
        text:
          n.decision === "rejected"
            ? t(locale, "posting_rejected_note", {
                title: n.title,
                reason: t(locale, `posting_reason.${n.reason ?? "other"}`),
              })
            : t(locale, `posting_${n.decision}_note`, { title: n.title }),
        keyboard: appLink(locale, `/employer/vacancies/${n.postingId}/edit`),
      };
    case "employer_posting_expiring":
      return {
        text: [
          t(locale, "posting_expiring_note", { title: n.title, date: localDate(n.expiresAt) }),
          ...(n.waiting ? [t(locale, "posting_expiring_waiting", { waiting: n.waiting })] : []),
        ].join(" "),
        keyboard: appLink(locale, "/employer/vacancies"),
      };
    // M5. The employer's texts never carry the candidate's name.
    case "employer_new_applicant":
      return {
        text: t(locale, "employer_new_applicant_note", { title: n.title }),
        keyboard: appLink(locale, `/employer/applicants/${n.submissionId}`),
      };
    case "employer_brief":
      return briefMessage(locale, n, []);
    case "employer_applicants_waiting":
      return {
        text: t(locale, "employer_applicants_waiting_note", { waiting: n.waiting, days: n.oldestDays }),
        keyboard: appLink(locale, "/employer/applicants"),
      };
    case "employer_update":
      return {
        text: t(
          locale,
          ["contacted", "interview", "offer", "rejected", "closed"].includes(n.stage)
            ? `employer_update_${n.stage}_note`
            : "employer_update_note",
          {
            job: jobLabel(n.title, n.company),
            reason: t(locale, `employer_reason.${n.reason ?? "not_stated"}`),
          },
        ),
        keyboard: appLink(locale, `/applications/${n.applicationId}`),
      };
    // M6. The employer's text never carries the candidate's name.
    case "interview_invite":
    case "interview_invite_cancelled":
      // H7: several offered times are listed; the candidate picks one in the app.
      if (n.kind === "interview_invite" && n.slots && n.slots.length > 1) {
        return {
          text: t(locale, "interview_invite_slots_note", {
            job: jobLabel(n.title, n.company),
            times: n.slots.map((s) => `• ${localDate(s)} ${localTime(s)}`).join("\n"),
          }),
          keyboard: appLink(locale, `/applications/${n.applicationId}`),
        };
      }
      return {
        text: t(locale, n.kind === "interview_invite" ? "interview_invite_note" : "interview_invite_cancelled_note", {
          job: jobLabel(n.title, n.company),
          date: localDate(n.startsAt),
          time: localTime(n.startsAt),
        }),
        keyboard: appLink(locale, `/applications/${n.applicationId}`),
      };
    case "employer_invite_answered":
      return {
        text: t(locale, `employer_invite_${n.answer}_note`, {
          title: n.title,
          date: localDate(n.startsAt),
          time: localTime(n.startsAt),
          reason: t(locale, `invite_reason.${n.reason ?? "time"}`),
        }),
        keyboard: appLink(locale, `/employer/applicants/${n.submissionId}`),
      };
    case "employer_offer":
      return {
        text: t(locale, `employer_offer_${n.event}_note`, {
          job: jobLabel(n.title, n.company),
          date: localDate(`${n.answerBy}T12:00:00Z`),
        }),
        keyboard: appLink(locale, `/applications/${n.applicationId}`),
      };
    case "employer_invitation":
      return {
        text: t(locale, "employer_invitation_note", { company: n.company ?? "", title: n.title }),
        keyboard: appLink(locale, `/jobs/${n.vacancyId}`, t(locale, "employer_invitation_open")),
      };
    case "employer_offer_answered":
      return {
        text: t(locale, `employer_offer_answered.${n.answer}`, { title: n.title }),
        keyboard: appLink(locale, `/employer/applicants/${n.submissionId}`),
      };
    // H8: numbers only, so nothing about a person reaches Telegram.
    case "employer_weekly_report":
      return {
        text: [
          t(locale, "weekly_title", { company: n.companyName }),
          t(locale, "weekly_numbers", { applied: n.applied, answered: n.answered, interviews: n.interviews, hires: n.hires }),
          ...(n.answerRate === null ? [] : [t(locale, "weekly_rate", { rate: Math.round(n.answerRate * 10) })]),
        ].join("\n"),
        keyboard: appLink(locale, `/employer/reports/${n.week}`, t(locale, "weekly_open")),
      };
    default:
      return null;
  }
}

/** The morning brief (H5): one line per thing that needs the member, and buttons to review the new ones or open the app. */
export function briefMessage(locale: Locale, n: Extract<Notification, { kind: "employer_brief" }>, names: string[]): Send {
  const lines = [t(locale, "brief_title", { company: n.companyName })];
  if (n.newApplicants) lines.push(`• ${t(locale, "brief_new", { count: n.newApplicants })}`);
  if (n.waiting)
    lines.push(
      `• ${t(locale, "brief_waiting", { count: n.waiting })}${names.length ? `: ${names.join(", ")}${n.waiting > names.length ? "…" : ""}` : ""}`,
    );
  if (n.interviewsToday) lines.push(`• ${t(locale, "brief_interviews", { count: n.interviewsToday })}`);
  if (n.offersWaiting) lines.push(`• ${t(locale, "brief_offers", { count: n.offersWaiting })}`);
  if (n.closingSoon) lines.push(`• ${t(locale, "brief_closing", { count: n.closingSoon })}`);
  const keyboard = new InlineKeyboard();
  if (n.newApplicants && n.reviewPostingId)
    openButton(keyboard, locale, `/employer/vacancies/${n.reviewPostingId}/review`, t(locale, "brief_review_new"));
  openButton(keyboard, locale, "/employer", t(locale, "card_open"));
  return { text: lines.join("\n"), keyboard: keyboard.inline_keyboard.flat().length ? keyboard : undefined };
}

export const telegramChannel: DeliveryChannel = {
  name: "telegram",
  async deliver(user, n) {
    const bot = botApi();
    if (!bot || !user.telegramId) return false;
    const chat = user.telegramId;
    const locale = user.locale;
    const opts = { parse_mode: "HTML" as const, link_preview_options: { is_disabled: true } };

    if (n.kind === "match" || n.kind === "digest") {
      const ids = n.kind === "match" ? [n.matchId] : n.matchIds;
      const rows = ids.length
        ? await db
            .select({ match: matches, vacancy: vacancies })
            .from(matches)
            .innerJoin(vacancies, eq(vacancies.id, matches.vacancyId))
            .where(and(inArray(matches.id, ids), eq(matches.userId, user.id)))
        : [];
      rows.sort((a, b) => ids.indexOf(a.match.id) - ids.indexOf(b.match.id));
      if (n.kind === "digest") {
        const lines = [];
        if (rows.length) lines.push(`<b>${escapeHtml(t(locale, "digest_title", { count: rows.length }))}</b>`);
        if (n.sentApplicationIds.length) {
          const sent = await db
            .select({ title: vacancies.title, company: vacancies.company })
            .from(applications)
            .innerJoin(vacancies, eq(vacancies.id, applications.vacancyId))
            .where(and(inArray(applications.id, n.sentApplicationIds), eq(applications.userId, user.id)));
          lines.push("", escapeHtml(t(locale, "digest_sent_summary", { count: sent.length })));
          for (const s of sent) lines.push(`• ${escapeHtml(jobLabel(s.title, s.company))}`);
        }
        if (!lines.length) return false;
        await bot.sendMessage(chat, lines.join("\n").trim(), opts);
      }
      for (const { match, vacancy } of rows) {
        const header = n.kind === "match" ? t(locale, "new_match") : undefined;
        await bot.sendMessage(chat, vacancyCard(locale, vacancy, match, header), {
          ...opts,
          reply_markup: matchKeyboard(locale, match.id, vacancy.id, await sourceUrl(vacancy.id)),
        });
      }
      return rows.length > 0 || n.kind === "digest";
    }

    // H5: a member's Telegram setting for the company decides which workspace messages reach Telegram.
    if (isEmployerKind(n.kind) && "companyId" in n && !(await telegramAllowed(user.id, n.companyId, n.kind))) return false;
    if (n.kind === "employer_new_applicant") return sendCard(bot, user, n);
    if (n.kind === "employer_brief") {
      const brief = briefMessage(locale, n, n.waiting ? await waitingNames(n.companyId, new Date(), 3, user.id) : []);
      await bot.sendMessage(chat, escapeHtml(brief.text), { ...opts, reply_markup: brief.keyboard });
      return true;
    }

    // H7: the team's interview messages carry the applicant's name, read now; once the CV is gone there is nothing to send.
    if (n.kind === "employer_interview_reminder" || n.kind === "employer_interview_outcome") {
      const name = await applicantName(n.submissionId);
      if (!name) return false;
      const message =
        n.kind === "employer_interview_reminder"
          ? reminderMessage(locale, n, name, { date: localDate, time: localTime })
          : outcomeMessage(locale, n, name);
      await bot.sendMessage(chat, escapeHtml(message.text), { ...opts, reply_markup: message.keyboard });
      return true;
    }

    // H12: a mention names the applicant as written, read now; once the CV is gone there is nothing to send.
    if (n.kind === "employer_mention") {
      const name = await applicantName(n.submissionId);
      if (!name) return false;
      const text = n.by
        ? t(locale, "employer_mention_note", { by: n.by, name, title: n.title })
        : t(locale, "employer_mention_note_anon", { name, title: n.title });
      const keyboard = openButton(new InlineKeyboard(), locale, `/employer/applicants/${n.submissionId}`);
      await bot.sendMessage(chat, escapeHtml(text), {
        ...opts,
        reply_markup: keyboard.inline_keyboard.flat().length ? keyboard : undefined,
      });
      return true;
    }

    const rendered = renderText(locale, n);
    if (!rendered) return false;
    await bot.sendMessage(chat, escapeHtml(rendered.text), { ...opts, reply_markup: rendered.keyboard });
    return true;
  },
};
