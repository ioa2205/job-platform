import type { Interview, InterviewPrep } from "@/api/types";

export function featured(interviews: Interview[], now: number): Interview | undefined {
  return interviews
    .filter((item) => item.status === "scheduled" && Date.parse(item.startsAt) >= now)
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt))[0];
}

export function practisedCount(prep: InterviewPrep | null): number {
  return prep?.questions.filter((question) => question.practice.length > 0).length ?? 0;
}

export function toStartsAt(date: string, time: string): string {
  return new Date(`${date}T${time}`).toISOString();
}

export function splitUpcomingPast(items: Interview[], now: number): { upcoming: Interview[]; past: Interview[] } {
  return {
    upcoming: items
      .filter((item) => item.status === "scheduled" && Date.parse(item.startsAt) >= now)
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt)),
    past: items
      .filter((item) => item.status !== "scheduled" || Date.parse(item.startsAt) < now)
      .sort((a, b) => b.startsAt.localeCompare(a.startsAt)),
  };
}
