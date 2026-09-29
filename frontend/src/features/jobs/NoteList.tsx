import { Link } from "@tanstack/react-router";
import type { MatchNote } from "@/api/types";
import { Icon } from "@/components/Icon";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/cn";
import { noteText } from "./format";

export function NoteList({
  reasons = [],
  gaps = [],
  unknowns = [],
  night = false,
  compact = false,
}: {
  reasons?: MatchNote[];
  gaps?: MatchNote[];
  unknowns?: MatchNote[];
  night?: boolean;
  compact?: boolean;
}) {
  const i18n = useI18n();
  const groups = [
    { kind: "reason", notes: reasons },
    { kind: "gap", notes: gaps },
    { kind: "unknown", notes: unknowns },
  ] as const;
  return (
    <ul className={cn("space-y-4", compact && "space-y-2 text-[0.9375rem]")}>
      {groups.flatMap(({ kind, notes }) =>
        notes.map((note, index) => (
          <li key={`${kind}-${index}`} className="flex items-start gap-3">
            <span
              aria-hidden="true"
              className={cn(
                "mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full",
                kind === "reason"
                  ? "bg-lime text-ink"
                  : kind === "gap"
                    ? "bg-apricot text-ink"
                    : night
                      ? "ring-2 ring-on-night-3 ring-inset"
                      : "ring-2 ring-ink-3 ring-inset",
              )}
            >
              {kind === "reason" ? (
                <Icon name="check" size={11} strokeWidth={2.5} />
              ) : kind === "gap" ? (
                <span className="size-1.5 rounded-full bg-apricot-ink" />
              ) : null}
            </span>
            <div className="min-w-0">
              <p className={cn(compact && "line-clamp-1", kind === "unknown" && (night ? "text-on-night-2" : "text-ink-3"))}>
                {noteText(i18n, note, kind)}
              </p>
              {night && ["skills_missing", "language_missing", "your_experience_unknown"].includes(note.code) && (
                <Link to="/profile" className="inline-flex min-h-11 items-center font-semibold text-lime">
                  {i18n.t("jobs.answerProfile")}
                </Link>
              )}
            </div>
          </li>
        )),
      )}
    </ul>
  );
}
