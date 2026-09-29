import type { TodayView } from "@/api/types";

export interface StackItem {
  id: string;
  title: string;
  company: string | null;
  place: string;
  ready: boolean;
}

/** Prepared applications first (they are ready to review), then the best other matches. */
export function stackItems(today: TodayView, formatName: (format: string) => string): StackItem[] {
  const place = (city: string | null, format: string | null) => [city, format && formatName(format)].filter(Boolean).join(", ");
  const prepared = today.prepared.map(({ applicationId, vacancy }) => ({
    id: applicationId,
    title: vacancy.title,
    company: vacancy.company,
    place: place(vacancy.city, vacancy.workFormat),
    ready: true,
  }));
  const matches = today.topMatches.map(({ matchId, vacancy }) => ({
    id: matchId,
    title: vacancy.title,
    company: vacancy.company,
    place: place(vacancy.city, vacancy.workFormat),
    ready: false,
  }));
  return [...prepared, ...matches].slice(0, 3);
}
