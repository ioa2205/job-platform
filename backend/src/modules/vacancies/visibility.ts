import { sql, type SQLWrapper } from "drizzle-orm";
import { vacancies } from "../../db/schema.js";

/**
 * A vacancy an employer posted (EMPLOYER_ADMIN_PLAN.md M3) exists for candidates only while its posting is
 * published and its company is not suspended. Drafts never have a vacancy; paused, pending, rejected and closed
 * postings keep theirs for history, hidden by this rule. Collected vacancies (no company) are unaffected.
 */
export function employerVacancyLive() {
  return sql`(${vacancies.companyId} is null or exists (
    select 1 from postings p join companies c on c.id = p.company_id
    where p.vacancy_id = ${vacancies.id} and p.company_id = ${vacancies.companyId} and p.status = 'published'
    and c.suspended_at is null
  ))`;
}

/** Public collection must not merge into a historical record containing private contributions. */
export function publicVacancy() {
  return sql`(${vacancies.ownerUserId} is null and not exists (
    select 1 from vacancy_listings vl join listings l on l.id = vl.listing_id join sources s on s.id = l.source_id
    where vl.vacancy_id = ${vacancies.id} and s.kind = 'manual'
  ) and ${employerVacancyLive()})`;
}

/**
 * Also protects historical manual records predating owner_user_id. A public link cannot make private
 * contributions public. Mixed owners or an unattributed manual source require a source audit; hide
 * that ambiguous record from every account rather than copying one owner's data to another.
 */
export function visibleVacancy(userId: string | SQLWrapper) {
  return sql`(not exists (
    select 1 from vacancy_listings vl join listings l on l.id = vl.listing_id join sources s on s.id = l.source_id
    where vl.vacancy_id = ${vacancies.id} and s.kind = 'manual' and l.added_by_user_id is distinct from ${userId}::uuid
  ) and (${vacancies.ownerUserId} = ${userId}::uuid or (${vacancies.ownerUserId} is null and (
    not exists (select 1 from vacancy_listings vl where vl.vacancy_id = ${vacancies.id})
    or exists (select 1 from vacancy_listings vl join listings l on l.id = vl.listing_id join sources s on s.id = l.source_id
      where vl.vacancy_id = ${vacancies.id} and (s.kind <> 'manual' or l.added_by_user_id = ${userId}::uuid))
  ))) and ${employerVacancyLive()})`;
}
