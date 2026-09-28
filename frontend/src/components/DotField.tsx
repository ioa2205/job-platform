import { cn } from "@/lib/cn";

/**
 * D09's night sky of vacancies: every dot is one vacancy read overnight, and a few light up lime
 * (the assistant found them). The dots appear in turn, the lime ones breathe, and a faint lime band
 * sweeps across as if reading. Decorative; all motion stops under reduced motion.
 */
const read: readonly [number, number][] = [
  [13.5, 11.8],
  [44.2, 6.3],
  [72.4, 22.9],
  [23.7, 34],
  [90.4, 42.4],
  [54.5, 50.7],
  [8.3, 64.6],
  [80.1, 75.7],
  [64.7, 92.4],
];
const likely: readonly [number, number][] = [
  [34, 14.6],
  [82.7, 9],
  [92.9, 59],
];
const found: readonly [number, number][] = [
  [62, 36.6],
  [38.9, 56],
  [15.8, 44.9],
];

const grid = "bg-[radial-gradient(circle,var(--dot)_1.4px,transparent_1.9px)] [background-size:12px_12px]";

export function DotField({ className, delay = 0 }: { className?: string; delay?: number }) {
  const at = (x: number, y: number, step: number) => ({ left: `${x}%`, top: `${y}%`, animationDelay: `${delay + step}ms` });
  return (
    <div aria-hidden="true" className={cn("relative", className)}>
      <div className={cn("absolute inset-0 [--dot:rgb(255_255_255/0.2)]", grid)} />
      <div
        className={cn(
          "absolute inset-0 animate-scan [mask-image:linear-gradient(90deg,transparent,black_40%,black_60%,transparent)] [mask-size:40%_100%] [mask-repeat:no-repeat] opacity-60 [--dot:var(--d09-lime)]",
          grid,
        )}
      />
      {read.map(([x, y], index) => (
        <span key={`r${index}`} className="absolute size-1.5 animate-pop rounded-full bg-white/55" style={at(x, y, 200 + index * 90)} />
      ))}
      {likely.map(([x, y], index) => (
        <span key={`l${index}`} className="absolute size-2 animate-pop rounded-full bg-lime/70" style={at(x, y, 1100 + index * 140)} />
      ))}
      {found.map(([x, y], index) => (
        <span key={`f${index}`} className="absolute size-3 animate-pop rounded-full bg-lime" style={at(x, y, 1600 + index * 220)}>
          <span className="absolute inset-0 animate-glow rounded-full" style={{ animationDelay: `${delay + 2400 + index * 400}ms` }} />
        </span>
      ))}
    </div>
  );
}
