import type { Locale } from "@/i18n/locales";

const months = {
  "uz-Latn": ["yanvar", "fevral", "mart", "aprel", "may", "iyun", "iyul", "avgust", "sentabr", "oktabr", "noyabr", "dekabr"],
  "uz-Cyrl": ["январ", "феврал", "март", "апрел", "май", "июн", "июл", "август", "сентябр", "октябр", "ноябр", "декабр"],
};
const weekdays = {
  "uz-Latn": ["yakshanba", "dushanba", "seshanba", "chorshanba", "payshanba", "juma", "shanba"],
  "uz-Cyrl": ["якшанба", "душанба", "сешанба", "чоршанба", "пайшанба", "жума", "шанба"],
};
const englishMonths = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const englishDays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** Some WebViews ship incomplete Uzbek ICU data ("M10"). Keep month/day names in both scripts explicit. */
export function formatDate(
  value: string | number | Date,
  locale: Locale,
  options: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" },
): string {
  const uzbek = locale === "uz-Latn" || locale === "uz-Cyrl";
  const formatter = new Intl.DateTimeFormat(uzbek ? "en-GB" : locale, { hourCycle: "h23", ...options });
  const date = value instanceof Date ? value : new Date(value);
  if (!uzbek) return formatter.format(date);
  return formatter
    .formatToParts(date)
    .map((part) => {
      if (part.type === "month" && !/^\d+$/.test(part.value)) {
        const index = englishMonths.indexOf(part.value.slice(0, 3));
        return months[locale][index] ?? part.value;
      }
      if (part.type === "weekday") {
        const index = englishDays.indexOf(part.value.slice(0, 3));
        const day = weekdays[locale][index];
        return day ? (options.weekday === "short" || options.weekday === "narrow" ? day.slice(0, 3) : day) : part.value;
      }
      return part.value;
    })
    .join("");
}
