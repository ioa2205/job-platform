import { useId, useState } from "react";
import { Button } from "@/components/Button";
import { buttonClass } from "@/components/buttonStyles";
import { Icon } from "@/components/Icon";
import { useI18n } from "@/i18n";
import { announce } from "@/lib/announce";
import { cn } from "@/lib/cn";
import { config } from "@/lib/config";
import { errorMessage } from "@/lib/errorMessage";
import { POST_STYLES, useTelegramPost, type PostStyle } from "./brand";
import { useEmployerPublic } from "./queries";
import { publicVacancyUrl, shareText, telegramShareUrl } from "./share";

/**
 * "Copy link" and "Share in Telegram" for a live posting (EMPLOYER_ADMIN_PLAN.md M7), so employers put the link in
 * the channel posts they already write and applications arrive in their inbox. In the admins' preview the link opens
 * for admin accounts only, so the card says so and offers no Telegram share. HIRING_PLAN.md H11 adds the ready
 * Telegram post (short or full) and a note on link previews.
 */
export function SharePosting({
  companyId,
  postingId,
  vacancyId,
  title,
  writable = true,
}: {
  companyId: string;
  postingId: string;
  vacancyId: string;
  title: string;
  writable?: boolean;
}) {
  const { t } = useI18n();
  const id = useId();
  const open = useEmployerPublic();
  const url = publicVacancyUrl(vacancyId);
  const share = telegramShareUrl(url, t("employer.share.text", { title, app: config.appName }));

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      announce(t("employer.share.copied"));
    } catch {
      (document.getElementById(`${id}-link`) as HTMLInputElement | null)?.select();
    }
  }

  return (
    <section aria-labelledby={`${id}-title`} className="rounded-card bg-lime-soft p-5 sm:p-7">
      <h2 id={`${id}-title`} className="font-semibold">
        {t("employer.share.title")}
      </h2>
      <p className="mt-1 text-[0.9375rem] leading-relaxed text-lime-ink">{t(open ? "employer.share.body" : "employer.share.preview")}</p>
      <label htmlFor={`${id}-link`} className="sr-only">
        {t("employer.share.linkLabel")}
      </label>
      <input
        id={`${id}-link`}
        readOnly
        value={url}
        onFocus={(e) => e.currentTarget.select()}
        className="mt-4 h-11 w-full min-w-0 rounded-tile bg-surface px-3 text-sm text-ink-2"
      />
      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="secondary" onClick={() => void copy()}>
          <Icon name="document" size={18} />
          {t("employer.share.copy")}
        </Button>
        {open && (
          <a href={share} target="_blank" rel="noopener noreferrer" className={cn(buttonClass({ variant: "secondary" }))}>
            <Icon name="telegram" size={18} />
            {t("employer.share.telegram")}
          </a>
        )}
      </div>
      {open && <p className="mt-3 text-sm leading-relaxed text-lime-ink">{t("brand.post.previewNote")}</p>}
      {writable && <ReadyPost companyId={companyId} postingId={postingId} url={url} open={open} />}
    </section>
  );
}

/** The ready Telegram post: short or full, written on request, then copied or shared as it is. */
function ReadyPost({ companyId, postingId, url, open }: { companyId: string; postingId: string; url: string; open: boolean }) {
  const i18n = useI18n();
  const { t } = i18n;
  const id = useId();
  const [style, setStyle] = useState<PostStyle>("short");
  const post = useTelegramPost(companyId, postingId);
  const text = post.data?.text ?? null;

  function write(next: PostStyle) {
    setStyle(next);
    post.mutate(next, { onSuccess: () => announce(t("brand.post.label")) });
  }

  async function copy() {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      announce(t("brand.post.copied"));
    } catch {
      (document.getElementById(`${id}-post`) as HTMLTextAreaElement | null)?.select();
    }
  }

  return (
    <div className="mt-5 border-t border-lime-ink/15 pt-5" data-testid="telegram-post">
      <h3 className="font-semibold">{t("brand.post.title")}</h3>
      <p className="mt-1 text-sm leading-relaxed text-lime-ink">{t("brand.post.lead")}</p>
      <div role="radiogroup" aria-label={t("brand.post.styleLabel")} className="mt-3 inline-flex rounded-full bg-surface p-1">
        {POST_STYLES.map((s) => (
          <button
            key={s}
            type="button"
            role="radio"
            aria-checked={style === s}
            onClick={() => (text || post.isError ? write(s) : setStyle(s))}
            disabled={post.isPending}
            className={cn(
              "min-h-9 rounded-full px-4 text-sm font-semibold",
              style === s ? "bg-ink text-white" : "text-ink-2 hover:text-ink",
            )}
          >
            {t(`brand.post.${s}`)}
          </button>
        ))}
      </div>
      {!text && (
        <div className="mt-3">
          <Button variant="secondary" busy={post.isPending} onClick={() => write(style)}>
            <Icon name="telegram" size={18} />
            {post.isPending ? t("brand.post.loading") : t("brand.post.write")}
          </Button>
        </div>
      )}
      {post.isError && (
        <p role="alert" className="mt-3 text-sm text-danger">
          {t("brand.post.error")} {errorMessage(i18n, post.error)}
        </p>
      )}
      {text && (
        <>
          <label htmlFor={`${id}-post`} className="sr-only">
            {t("brand.post.label")}
          </label>
          <textarea
            id={`${id}-post`}
            readOnly
            value={text}
            rows={Math.min(14, text.split("\n").length + 1)}
            aria-busy={post.isPending || undefined}
            className={cn(
              "mt-3 w-full min-w-0 resize-y rounded-tile bg-surface p-3 text-sm leading-relaxed text-ink",
              post.isPending && "opacity-60",
            )}
          />
          {post.data?.source === "template" && <p className="mt-1 text-xs text-lime-ink">{t("brand.post.template")}</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => void copy()}>
              <Icon name="document" size={18} />
              {t("brand.post.copy")}
            </Button>
            {open && (
              <a
                href={telegramShareUrl(url, shareText(text, url))}
                target="_blank"
                rel="noopener noreferrer"
                className={cn(buttonClass({ variant: "secondary" }))}
              >
                <Icon name="telegram" size={18} />
                {t("brand.post.share")}
              </a>
            )}
          </div>
        </>
      )}
    </div>
  );
}
