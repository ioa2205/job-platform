/**
 * Uzbek mobile numbers: +998 and 9 digits. The candidate types the 9 digits; pasting a full number
 * ("+998 90 123 45 67", "998901234567") works too.
 */
export function nationalDigits(input: string): string {
  let digits = input.replace(/\D/g, "");
  if (digits.length > 9 && digits.startsWith("998")) digits = digits.slice(3);
  return digits.slice(0, 9);
}

/** "901234567" → "90 123 45 67" (grouped as it is read aloud). */
export function formatNational(digits: string): string {
  return [digits.slice(0, 2), digits.slice(2, 5), digits.slice(5, 7), digits.slice(7, 9)].filter(Boolean).join(" ");
}

export const fullNumber = (digits: string) => `+998${digits}`;

/** "+998901234567" → "+998 90 123 45 67". */
export const displayNumber = (phone: string) => `+998 ${formatNational(nationalDigits(phone))}`;

/**
 * The number waiting for its SMS code. Kept in memory only (not in the URL or browser storage);
 * a reload returns to the phone form.
 */
let pending: { phone: string; resendAt: number } | null = null;

export const pendingPhone = {
  get: () => pending,
  set: (phone: string, resendAfterSeconds: number) => {
    pending = { phone, resendAt: Date.now() + resendAfterSeconds * 1000 };
  },
  clear: () => {
    pending = null;
  },
};
