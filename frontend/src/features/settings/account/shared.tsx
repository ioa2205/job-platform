import type { ReactNode } from "react";

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="mb-4 text-[0.9375rem] font-semibold text-ink-3">{title}</h2>
      <div className="space-y-2 rounded-card bg-surface px-6 py-2 sm:px-8">{children}</div>
    </section>
  );
}

export function Row({ title, detail, action }: { title: ReactNode; detail?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-2 py-4">
      <div className="min-w-0 flex-1">
        <p className="font-semibold">{title}</p>
        {detail && <p className="mt-1 text-sm leading-relaxed text-ink-3">{detail}</p>}
      </div>
      {action && <div className="max-w-full shrink-0">{action}</div>}
    </div>
  );
}

export const quietAction =
  "min-h-11 cursor-pointer rounded-full px-2 font-semibold text-ink-2 hover:text-ink disabled:cursor-wait disabled:opacity-50";
export const dangerAction =
  "min-h-11 cursor-pointer rounded-full px-2 font-semibold text-apricot-deep disabled:cursor-wait disabled:opacity-50";
export const inlineField = "h-11 min-w-0 rounded-full bg-canvas px-4 outline-none focus-visible:shadow-[0_0_0_3px_var(--d09-lime)]";
