import { sql, type SQLWrapper } from "drizzle-orm";
import { vacancies } from "../../db/schema.js";

/** Public collection must not merge into a historical record containing private contributions. */
export function publicVacancy() {
  return sql`(${vacancies.ownerUserId} is null and not exists (
    select 1 from vacancy_listings vl join listings l on l.id = vl.listing_id join sources s on s.id = l.source_id
    where vl.vacancy_id = ${vacancies.id} and s.kind = 'manual'
  ))`;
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
  ))))`;
}
