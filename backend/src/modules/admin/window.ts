import { z } from "zod";
import { config } from "../../config.js";
import { sqlClient as sql } from "../../db/client.js";

export const REPORT_DAYS = [1, 7, 30, 90] as const;
export type ReportDays = (typeof REPORT_DAYS)[number];

export const DaysSchema = z.coerce
  .number()
  .pipe(z.union([z.literal(1), z.literal(7), z.literal(30), z.literal(90)]))
  .default(30);

export const nonNeg = z.number().nonnegative();

export type ReportWindow = {
  days: ReportDays;
  timezone: string;
  from: string;
  to: string;
  prevFrom: string;
  prevTo: string;
  monthFrom: string;
  fromDate: string;
  todayDate: string;
  monthStartDate: string;
  monthEndDate: string;
  dates: string[];
  monthDates: string[];
  fullMonthDates: string[];
  utcFromDay: string;
  utcToDay: string;
};

/** Enumerates inclusive YYYY-MM-DD calendar dates cleanly across month/year boundaries. */
export function dateRange(startYmd: string, endYmd: string): string[] {
  const [sy, sm, sd] = startYmd.split("-").map(Number);
  const [ey, em, ed] = endYmd.split("-").map(Number);
  if (!sy || !sm || !sd || !ey || !em || !ed) return [];
  const start = Date.UTC(sy, sm - 1, sd);
  const end = Date.UTC(ey, em - 1, ed);
  if (end < start) return [];
  const out: string[] = [];
  for (let ms = start; ms <= end; ms += 86_400_000) {
    out.push(new Date(ms).toISOString().slice(0, 10));
  }
  return out;
}

/**
 * Computes half-open [from, to) and [prevFrom, prevTo) reporting windows in the configured TIMEZONE
 * using one shared server timestamp.
 */
export async function reportWindow(days: ReportDays, now = new Date()): Promise<ReportWindow> {
  const timezone = config.TIMEZONE;
  const to = now.toISOString();
  const [row] = await sql<
    {
      from: string;
      prevFrom: string;
      monthFrom: string;
      fromDate: string;
      todayDate: string;
      monthStartDate: string;
      monthEndDate: string;
    }[]
  >`select
    ((date_trunc('day', ${to}::timestamptz at time zone ${timezone}) - (${days} - 1) * interval '1 day') at time zone ${timezone})::text as "from",
    ((date_trunc('day', ${to}::timestamptz at time zone ${timezone}) - (${days} * 2 - 1) * interval '1 day') at time zone ${timezone})::text as "prevFrom",
    (date_trunc('month', ${to}::timestamptz at time zone ${timezone}) at time zone ${timezone})::text as "monthFrom",
    ((date_trunc('day', ${to}::timestamptz at time zone ${timezone}) - (${days} - 1) * interval '1 day')::date)::text as "fromDate",
    ((${to}::timestamptz at time zone ${timezone})::date)::text as "todayDate",
    ((date_trunc('month', ${to}::timestamptz at time zone ${timezone}))::date)::text as "monthStartDate",
    (((date_trunc('month', ${to}::timestamptz at time zone ${timezone}) + interval '1 month') - interval '1 day')::date)::text as "monthEndDate"`;

  const from = new Date(row!.from).toISOString();
  const prevFrom = new Date(row!.prevFrom).toISOString();
  const monthFrom = new Date(row!.monthFrom).toISOString();
  return {
    days,
    timezone,
    from,
    to,
    prevFrom,
    prevTo: from,
    monthFrom,
    fromDate: row!.fromDate,
    todayDate: row!.todayDate,
    monthStartDate: row!.monthStartDate,
    monthEndDate: row!.monthEndDate,
    dates: dateRange(row!.fromDate, row!.todayDate),
    monthDates: dateRange(row!.monthStartDate, row!.todayDate),
    fullMonthDates: dateRange(row!.monthStartDate, row!.monthEndDate),
    utcFromDay: from.slice(0, 10),
    utcToDay: to.slice(0, 10),
  };
}
