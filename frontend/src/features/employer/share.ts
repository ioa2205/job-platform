/** Sharing a live posting (EMPLOYER_ADMIN_PLAN.md M7). */

/** The public page of a live vacancy (`/v/$vacancyId`), on this site's own address. */
export function publicVacancyUrl(vacancyId: string, origin = window.location.origin): string {
  return `${origin}/v/${vacancyId}`;
}

/** Telegram's own share sheet: https://t.me/share/url with the link and a short line. */
export function telegramShareUrl(url: string, text: string): string {
  return `https://t.me/share/url?${new URLSearchParams({ url, text }).toString()}`;
}
