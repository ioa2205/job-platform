/** Links on the company card (EMPLOYER_ADMIN_PLAN.md M7): only safe, well-formed addresses become links. */

/** "@name" → https://t.me/name; anything else is not linked. */
export function telegramUrl(handle: string | null): string | null {
  const match = handle ? /^@([A-Za-z][A-Za-z0-9_]{3,31})$/.exec(handle) : null;
  return match ? `https://t.me/${match[1]}` : null;
}

/** Only https addresses become links (the API already refuses others). */
export function websiteUrl(value: string | null): string | null {
  if (!value) return null;
  try {
    return new URL(value).protocol === "https:" ? value : null;
  } catch {
    return null;
  }
}
