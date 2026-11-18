/** Contact formats employers type, shared by the company profile and postings. */

const TELEGRAM_RE = /^(?:https:\/\/)?(?:t\.me\/|@)?([A-Za-z][A-Za-z0-9_]{4,31})$/;

/** "@company_hr", "company_hr" and "https://t.me/company_hr" are all stored as "@company_hr". */
export function normalizeTelegram(value: string): string | null {
  const match = TELEGRAM_RE.exec(value.trim());
  return match ? `@${match[1]}` : null;
}

/** https only, no credentials, a real host. Employers type it, candidates will click it. */
export function isHttpsUrl(value: string, maxLength = 200): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && url.hostname.includes(".") && value.length <= maxLength;
  } catch {
    return false;
  }
}
