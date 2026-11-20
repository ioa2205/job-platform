import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/Button";
import { useI18n } from "@/i18n";
import { announce } from "@/lib/announce";
import { shownStatus } from "./posting-status";
import { CloseDialog } from "./PostingEditor";
import { closePreviewQueryOptions, postingQueryOptions } from "./postings";

/**
 * H7 backend 8: after someone is marked hired, "Close the vacancy and tell the N people waiting?" or "Keep it open
 * (hiring more people)". Closing opens the vacancy's own close dialog (H4), with its reason and choices. Shown only
 * while the vacancy is live.
 */
export function HiredPrompt({
  companyId,
  postingId,
  name,
  onDone,
}: {
  companyId: string;
  postingId: string;
  name: string;
  onDone: () => void;
}) {
  const { t } = useI18n();
  const posting = useQuery(postingQueryOptions(companyId, postingId));
  const preview = useQuery(closePreviewQueryOptions(companyId, postingId));
  const [closing, setClosing] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const live = posting.data && shownStatus(posting.data) === "published";
  useEffect(() => {
    if (live) heading.current?.focus();
  }, [live]);
  if (!posting.data || !live) return null;
  if (closing) {
    return (
      <CloseDialog
        posting={posting.data}
        onClose={onDone}
        onDone={(result) => {
          announce(result.told ? t("employer.answering.close.told", { count: result.told }) : t("employer.vacancy.done.close"));
          onDone();
        }}
      />
    );
  }
  const waiting = preview.data?.waiting ?? 0;
  return (
    <section aria-labelledby="hired-prompt" className="rounded-card bg-lime-soft p-6 text-lime-ink">
      <h2 id="hired-prompt" ref={heading} tabIndex={-1} className="text-xl font-semibold outline-none">
        {waiting > 0 ? t("employer.interviewing.hired.title", { count: waiting }) : t("employer.interviewing.hired.titleNone")}
      </h2>
      <p className="mt-2 text-[0.9375rem]">{t("employer.interviewing.hired.lead", { name })}</p>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button onClick={() => setClosing(true)}>{t("employer.interviewing.hired.close")}</Button>
        <Button
          variant="secondary"
          className="bg-surface"
          onClick={() => {
            announce(t("employer.interviewing.hired.kept"));
            onDone();
          }}
        >
          {t("employer.interviewing.hired.keep")}
        </Button>
      </div>
    </section>
  );
}
