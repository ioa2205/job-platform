import { and, eq, lt } from "drizzle-orm";
import { db } from "../../db/client.js";
import { vacancies } from "../../db/schema.js";

/** Marks vacancies past their deadline or 30-day window as expired. They leave the "new" feed. */
export async function expireVacancies(now = new Date()): Promise<number> {
  const rows = await db
    .update(vacancies)
    .set({ status: "expired" })
    .where(and(eq(vacancies.status, "active"), lt(vacancies.expiresAt, now)))
    .returning({ id: vacancies.id });
  return rows.length;
}
