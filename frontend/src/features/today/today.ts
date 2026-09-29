import type { TodayView } from "@/api/types";

export function headlineState(today: Pick<TodayView, "prepared" | "topMatches">): "prepared" | "matches" | "nothing" {
  return today.prepared.length ? "prepared" : today.topMatches.length ? "matches" : "nothing";
}
export type TodayItem = ({ kind: "prepared" } & TodayView["prepared"][number]) | ({ kind: "match" } & TodayView["topMatches"][number]);
export function stackItems(today: Pick<TodayView, "prepared" | "topMatches">): TodayItem[] {
  const seen = new Set<string>();
  return [
    ...today.prepared.map((p) => ({ ...p, kind: "prepared" as const })),
    ...today.topMatches.map((m) => ({ ...m, kind: "match" as const })),
  ]
    .filter((item) => {
      if (seen.has(item.vacancy.id)) return false;
      seen.add(item.vacancy.id);
      return true;
    })
    .slice(0, 3);
}
