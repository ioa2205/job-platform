/**
 * Things in a vacancy the assistant never handles on its own (PLAN.md → Always ask the candidate):
 * requests for personal documents or data, and tests, assignments or video interviews.
 * Patterns run on normalized text (lowercase, Cyrillic transliterated), so Uzbek, Russian and English match.
 */
import { normalize } from "./text.js";

const SENSITIVE: RegExp[] = [
  /\bpasport/,
  /\bpinfl\b/,
  /\bjshshir\b/,
  /\bid kart/,
  /\bpassport (copy|details|number)/,
  /sudlanmaganlik/,
  /\bspravk\w* o nesudimost/,
  /\bnesudimost/,
  /\bcriminal record/,
  /\btibbiy (malumotnoma|korik|kitobcha)/,
  /\bmedknij/,
  /\bmeditsinsk\w* knij/,
  /\bsanknij/,
  /\boilaviy holat/,
  /\bsemeyn\w* polojeni/,
  /\bmarital status/,
  /\bkarta raqam/,
  /\bnomer\w* kart/,
  /\bbank\w* rekvizit/,
  /\bcard number/,
];

const ASSESSMENT: RegExp[] = [
  /\btestov\w* zadani/,
  /\btest topshiri/,
  /\btestdan o/,
  /\btopshiriq(ni)? bajar/,
  /\bvideo ?intervyu/,
  /\bvideo ?interview/,
  /\bvideo ?suhbat/,
  /\bassessment\b/,
  /\btake[- ]home (task|assignment)/,
  /\btest (task|assignment)/,
];

export type AlwaysAsk = "sensitive_request" | "test_or_assessment";

export function alwaysAskReasons(text: string): AlwaysAsk[] {
  const n = normalize(text);
  const reasons: AlwaysAsk[] = [];
  if (SENSITIVE.some((re) => re.test(n))) reasons.push("sensitive_request");
  if (ASSESSMENT.some((re) => re.test(n))) reasons.push("test_or_assessment");
  return reasons;
}
