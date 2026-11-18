/**
 * "Who you reach" on the employer front page (LAUNCH_PLAN.md L4): two coarse counts, so a company sees the size of the
 * audience before it signs up, without anything that describes a person.
 *
 * - `profiles`: job seekers with a finished profile who have not paused the assistant (active, not admin).
 * - `vacanciesThisWeek`: vacancies first seen in the last 7 days that strangers may see.
 *
 * Each is rounded down (to tens, or hundreds from 1,000) and left out (null) below a floor, so an early, small number
 * neither looks empty nor lets anyone follow single sign-ups. Counted at most once per 10 minutes per process.
 */
import { and, count, eq, sql } from "drizzle-orm";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { db } from "../../db/client.js";
import { users, vacancies } from "../../db/schema.js";
import { SCAM_HIDE_THRESHOLD } from "../../lib/scam.js";
import { publicVacancy } from "../vacancies/visibility.js";
import { employerSideEnabled, employerSidePublic, routeNotFound } from "./flag.js";

export const REACH_MIN_PROFILES = 100;
export const REACH_MIN_VACANCIES = 50;
const CACHE_MS = 10 * 60_000;

const Reach = z.object({ profiles: z.number().int().nullable(), vacanciesThisWeek: z.number().int().nullable() });
type Reach = z.infer<typeof Reach>;

let cached: { at: number; value: Reach } | null = null;

/** Tests change the data between requests; production relies on the 10-minute expiry. */
export function forgetReach(): void {
  cached = null;
}

/** Rounded down so the number is honest ("more than") and does not move with every sign-up. */
export function coarse(value: number, floor: number): number | null {
  if (value < floor) return null;
  const step = value >= 1000 ? 100 : 10;
  return Math.floor(value / step) * step;
}

async function countReach(): Promise<Reach> {
  const [[profiles], [fresh]] = await Promise.all([
    db
      .select({ n: count() })
      .from(users)
      .where(and(eq(users.role, "candidate"), eq(users.status, "active"), eq(users.onboardingStep, "done"), eq(users.paused, false))),
    db
      .select({ n: count() })
      .from(vacancies)
      .where(
        and(
          publicVacancy(),
          eq(vacancies.market, "uz"),
          eq(vacancies.status, "active"),
          sql`${vacancies.firstSeenAt} >= now() - interval '7 days' and ${vacancies.firstSeenAt} <= now() + interval '5 minutes'`,
          sql`not exists (select 1 from jsonb_array_elements(${vacancies.flags}) flag where flag->>'severity' = 'danger')`,
          sql`${vacancies.scamScore} < ${SCAM_HIDE_THRESHOLD}`,
        ),
      ),
  ]);
  return {
    profiles: coarse(profiles?.n ?? 0, REACH_MIN_PROFILES),
    vacanciesThisWeek: coarse(fresh?.n ?? 0, REACH_MIN_VACANCIES),
  };
}

export const publicReachRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    "/public/reach",
    {
      config: { rateLimit: { max: 30, timeWindow: "1 minute" } },
      schema: {
        tags: ["public"],
        description:
          "Coarse audience counts for the employer front page: rounded down, null below a floor. 404 while the employer " +
          "side is closed to this visitor.",
        response: { 200: Reach },
      },
    },
    async (request, reply) => {
      if (!employerSideEnabled(request.auth?.user)) throw routeNotFound();
      if (!cached || Date.now() - cached.at > CACHE_MS) cached = { at: Date.now(), value: await countReach() };
      // With EMPLOYER_SIDE=admins the answer depends on who asks (404 for everyone else), so no shared cache may keep it.
      reply.header("Cache-Control", employerSidePublic() ? "public, max-age=600" : "private, no-store");
      return cached.value;
    },
  );
};
