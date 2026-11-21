import { config } from "@/lib/config";
import { cn } from "@/lib/cn";

/**
 * The product name in Unbounded, lower case, with the dot of the first "i" drawn as a lime circle
 * (the assistant's colour). Decorative: the surrounding link or heading carries the accessible name.
 */
export function Wordmark({ className }: { className?: string }) {
  const name = config.appName.toLowerCase();
  const dotted = name.indexOf("i");

  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-flex shrink-0 items-baseline font-display leading-none font-semibold tracking-[-0.04em] whitespace-nowrap",
        className,
      )}
    >
      {dotted < 0 ? (
        name
      ) : (
        <>
          {name.slice(0, dotted)}
          <span className="relative inline-block">
            ı
            <span className="absolute top-[-0.06em] left-1/2 -ml-[0.15em] size-[0.3em] rounded-full bg-lime" />
          </span>
          {name.slice(dotted + 1)}
        </>
      )}
    </span>
  );
}
