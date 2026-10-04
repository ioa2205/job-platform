import { config } from "../../config.js";
import { transliterate } from "../../lib/text.js";

/** Preserve old raw posts for review. Any deadline signal is deliberately routed to extraction. */
export function staleAutomaticPost(
  post: { postedAt: Date | null; rawText: string; addedByUserId: string | null },
  now = new Date(),
): boolean {
  if (post.addedByUserId || !post.postedAt || now.getTime() - post.postedAt.getTime() <= config.VACANCY_MAX_AGE_DAYS * 86400000)
    return false;
  // Dates and deadline wording are ambiguous across languages. Err toward reading the post.
  if (
    /(deadline|closing date|apply by|muddat|muddati|oxirgi sana|gacha|дедлайн|срок|до\s+\d|\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4})/i.test(
      `${post.rawText}\n${transliterate(post.rawText)}`,
    )
  )
    return false;
  return true;
}

/** Narrow explicit seeker templates only. Contradictory hiring text or media always go to AI. */
export function obviousSeeker(text: string, hasImages: boolean): boolean {
  if (hasImages || !/^\s*(?:ish joyi kerak|ищу работу|looking for a job)\s*[:!\n]/i.test(text)) return false;
  return !/(xodim(?:lar)? kerak|ishga taklif|ishga qabul|vakansiya|ваканси|требует|требуются|hiring|we are looking|join our team)/i.test(
    text,
  );
}
