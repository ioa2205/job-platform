/**
 * The feed's rules for which matches a candidate is shown on the default "New" tab, shared by the feed and by the
 * employer overview's "shown" number (EMPLOYER_ADMIN_PLAN.md M5 step 7), so both always count the same thing.
 */
import { isNull, sql } from "drizzle-orm";
import { config } from "../../config.js";
import { matches, vacancies } from "../../db/schema.js";

export function feedRules() {
  const discovery = config.CANDIDATE_ASSESSMENT_MODE === "enabled";
  const eligible = discovery ? sql`${matches.assessment}->>'eligibility' = 'eligible'` : isNull(matches.excludedBy);
  const rank = discovery ? sql<number>`coalesce((${matches.assessment}->>'rank')::int, 0)` : matches.score;
  const live = sql`${vacancies.status} = 'active' and (${vacancies.expiresAt} is null or ${vacancies.expiresAt} > now()) and (${vacancies.deadline} is null or ${vacancies.deadline} > now())`;
  const shortlist = discovery ? sql`(${rank} >= 20 or ${matches.assessment}->>'fit' in ('good','strong'))` : sql`${matches.score} >= 45`;
  return { discovery, eligible, rank, live, shortlist };
}
