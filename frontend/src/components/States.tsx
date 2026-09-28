import type { UseQueryResult } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/cn";
import { errorMessage } from "@/lib/errorMessage";
import { useOnline } from "@/lib/useOnline";
import { Button } from "./Button";
import { Icon } from "./Icon";

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden="true" className={cn("animate-pulse rounded-panel bg-ink/[0.06]", className)} />;
}

/** A calm placeholder in the shape of a page while it loads. */
export function LoadingState({ className, lines = 3 }: { className?: string; lines?: number }) {
  const { t } = useI18n();
  return (
    <div role="status" aria-live="polite" className={cn("flex flex-col gap-4", className)}>
      <span className="sr-only">{t("states.loading")}</span>
      <Skeleton className="h-9 w-2/3 max-w-md" />
      {Array.from({ length: lines }, (_, index) => (
        <Skeleton key={index} className="h-24 w-full" />
      ))}
    </div>
  );
}

function StateFrame({
  tone,
  icon,
  title,
  body,
  action,
}: {
  tone: "plain" | "apricot";
  icon?: ReactNode;
  title: string;
  body?: string;
  action?: ReactNode;
}) {
  return (
    <div className={cn("flex flex-col items-start gap-3 rounded-card p-7 sm:p-9", tone === "apricot" ? "bg-apricot-soft" : "bg-surface")}>
      {icon}
      <h2 className="text-xl font-semibold tracking-[-0.01em]">{title}</h2>
      {body ? <p className="max-w-prose text-[0.9375rem] leading-relaxed text-ink-2">{body}</p> : null}
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  );
}

export function EmptyState({ title, body, action }: { title: string; body?: string; action?: ReactNode }) {
  return <StateFrame tone="plain" title={title} body={body} action={action} />;
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const i18n = useI18n();
  const detail = errorMessage(i18n, error);
  return (
    <div role="alert">
      <StateFrame
        tone="apricot"
        title={i18n.t("states.errorTitle")}
        body={detail}
        action={
          onRetry ? (
            <Button onClick={onRetry}>
              <Icon name="refresh" />
              {i18n.t("states.retry")}
            </Button>
          ) : undefined
        }
      />
    </div>
  );
}

export function OfflineState({ onRetry }: { onRetry?: () => void }) {
  const { t } = useI18n();
  return (
    <StateFrame
      tone="apricot"
      icon={<Icon name="offline" size={22} className="text-apricot-ink" />}
      title={t("states.offlineTitle")}
      body={t("states.offlineBody")}
      action={
        onRetry ? (
          <Button variant="secondary" onClick={onRetry}>
            {t("states.retry")}
          </Button>
        ) : undefined
      }
    />
  );
}

interface QueryStateProps<T> {
  query: UseQueryResult<T>;
  children: (data: T) => ReactNode;
  /** When true for the loaded data, `empty` renders instead of children. */
  isEmpty?: (data: T) => boolean;
  empty?: ReactNode;
  loading?: ReactNode;
}

/**
 * Loading, error, offline and empty handling for one query, the same way on every screen.
 * Data already on screen stays visible while offline or refetching; the offline banner explains.
 */
export function QueryState<T>({ query, children, isEmpty, empty, loading }: QueryStateProps<T>) {
  const online = useOnline();
  const retry = () => void query.refetch();

  if (query.data !== undefined) {
    if (isEmpty?.(query.data)) return <>{empty}</>;
    return <>{children(query.data)}</>;
  }
  if (!online || query.fetchStatus === "paused") return <OfflineState onRetry={retry} />;
  if (query.isError) return <ErrorState error={query.error} onRetry={retry} />;
  return <>{loading ?? <LoadingState />}</>;
}
