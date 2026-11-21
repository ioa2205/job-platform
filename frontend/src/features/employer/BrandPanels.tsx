import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useId, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/Button";
import { buttonClass } from "@/components/buttonStyles";
import { Icon } from "@/components/Icon";
import { authConfigQueryOptions } from "@/features/session/queries";
import { useI18n } from "@/i18n";
import { rich } from "@/i18n/rich";
import { announce } from "@/lib/announce";
import { cn } from "@/lib/cn";
import { formatDate } from "@/lib/dates";
import { errorMessage } from "@/lib/errorMessage";
import {
  IMAGE_ACCEPT,
  imageProblem,
  MAX_PHOTOS,
  memberLogoUrl,
  memberPhotoUrl,
  publicCompanyUrl,
  useConnectChannel,
  useDisconnectChannel,
  useRemoveImage,
  useUploadImage,
} from "./brand";
import { fieldClass } from "./CompanyForm";
import { useEmployerPublic } from "./queries";
import type { Company } from "./types";

/**
 * The Company page's brand panels (HIRING_PLAN.md H11): logo and photos, the company's own Telegram channel, and the
 * public page's address with a preview once the company is verified. Owners change them; recruiters see them.
 */
export function BrandPanels({ company, telegramLinked }: { company: Company; telegramLinked: boolean }) {
  return (
    <>
      <PublicPagePanel company={company} />
      <ImagesPanel company={company} />
      <ChannelPanel company={company} telegramLinked={telegramLinked} />
    </>
  );
}

const panel = "rounded-card bg-surface p-5 sm:p-6";
/** A Telegram username is Latin in every language. */
const CHANNEL_PLACEHOLDER = "@your_channel";

function PublicPagePanel({ company }: { company: Company }) {
  const { t } = useI18n();
  const id = useId();
  const open = useEmployerPublic();
  const url = company.slug ? publicCompanyUrl(company.slug) : null;

  async function copy() {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      announce(t("brand.publicPage.copied"));
    } catch {
      (document.getElementById(`${id}-link`) as HTMLInputElement | null)?.select();
    }
  }

  return (
    <section aria-labelledby={`${id}-title`} className={cn(panel, url && "bg-lime-soft")} data-testid="public-page-panel">
      <h2 id={`${id}-title`} className="text-xl font-semibold">
        {t("brand.publicPage.title")}
      </h2>
      <p className={cn("mt-2 text-[0.9375rem] leading-relaxed", url ? "text-lime-ink" : "text-ink-2")}>
        {url ? t("brand.publicPage.lead") : t("brand.publicPage.notVerified")}
      </p>
      {url && company.slug && (
        <>
          {!open && <p className="mt-2 text-sm text-lime-ink">{t("brand.publicPage.preview")}</p>}
          <label htmlFor={`${id}-link`} className="sr-only">
            {t("brand.publicPage.linkLabel")}
          </label>
          <input
            id={`${id}-link`}
            readOnly
            value={url}
            onFocus={(e) => e.currentTarget.select()}
            className="mt-4 h-11 w-full min-w-0 rounded-tile bg-surface px-3 text-sm text-ink-2"
          />
          <div className="mt-3 flex flex-wrap gap-2">
            <Link to="/c/$slug" params={{ slug: company.slug }} target="_blank" className={buttonClass({ variant: "secondary" })}>
              <Icon name="external" size={18} />
              {t("brand.publicPage.open")}
            </Link>
            <Button variant="secondary" onClick={() => void copy()}>
              <Icon name="document" size={18} />
              {t("brand.publicPage.copy")}
            </Button>
          </div>
        </>
      )}
    </section>
  );
}

function ImagesPanel({ company }: { company: Company }) {
  const i18n = useI18n();
  const { t } = i18n;
  const id = useId();
  const editable = company.role === "owner" && !company.suspended;
  const upload = useUploadImage(company.id);
  const remove = useRemoveImage(company.id);
  const logoInput = useRef<HTMLInputElement>(null);
  const photoInput = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const { logo, photos } = company.images;
  const busy = upload.isPending || remove.isPending;
  const error = problem ?? (upload.isError ? errorMessage(i18n, upload.error) : remove.isError ? errorMessage(i18n, remove.error) : null);

  function pick(kind: "logo" | "photo", input: HTMLInputElement) {
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    const issue = imageProblem(file);
    setProblem(issue ? t(`errors.${issue}`) : null);
    remove.reset();
    if (issue) return;
    upload.mutate({ kind, file }, { onSuccess: () => announce(t("brand.images.saved")) });
  }

  function drop(target: { kind: "logo" } | { kind: "photo"; photoId: string }) {
    setProblem(null);
    upload.reset();
    remove.mutate(target, { onSuccess: () => announce(t("brand.images.removed")) });
  }

  return (
    <section aria-labelledby={`${id}-title`} aria-busy={busy || undefined} className={panel} data-testid="images-panel">
      <h2 id={`${id}-title`} className="text-xl font-semibold">
        {t("brand.images.title")}
      </h2>
      <p className="mt-2 text-[0.9375rem] leading-relaxed text-ink-2">{t("brand.images.lead")}</p>
      {!editable && <p className="mt-2 text-sm text-ink-3">{t("brand.images.ownerOnly")}</p>}

      <h3 className="mt-5 font-semibold">{t("brand.images.logo")}</h3>
      <div className="mt-3 flex flex-wrap items-center gap-4">
        {logo ? (
          <img
            src={memberLogoUrl(company.id, logo.version)}
            crossOrigin="use-credentials"
            alt={t("brand.images.logoAlt", { company: company.name })}
            className="size-20 rounded-tile bg-canvas object-contain"
          />
        ) : (
          <span className="flex size-20 items-center justify-center rounded-tile bg-canvas text-center text-xs text-ink-3">
            {t("brand.images.noLogo")}
          </span>
        )}
        {editable && (
          <div className="flex flex-wrap gap-2">
            <input
              ref={logoInput}
              type="file"
              accept={IMAGE_ACCEPT}
              className="sr-only"
              tabIndex={-1}
              aria-hidden="true"
              onChange={(e) => pick("logo", e.currentTarget)}
              data-testid="logo-input"
            />
            <Button variant="secondary" disabled={busy} onClick={() => logoInput.current?.click()}>
              {logo ? t("brand.images.replaceLogo") : t("brand.images.uploadLogo")}
            </Button>
            {logo && (
              <Button variant="quiet" disabled={busy} onClick={() => drop({ kind: "logo" })}>
                {t("brand.images.removeLogo")}
              </Button>
            )}
          </div>
        )}
      </div>
      {editable && <p className="mt-2 text-sm text-ink-3">{t("brand.images.logoHelp")}</p>}

      <h3 className="mt-6 font-semibold">{t("brand.images.photos")}</h3>
      {editable && <p className="mt-1 text-sm text-ink-3">{t("brand.images.photosHelp", { max: MAX_PHOTOS })}</p>}
      {photos.length ? (
        <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
          {photos.map((photo, index) => (
            <li key={photo.id} className="min-w-0">
              <img
                src={memberPhotoUrl(company.id, photo)}
                crossOrigin="use-credentials"
                alt={t("brand.images.photoAlt", { n: index + 1, company: company.name })}
                className="aspect-[4/3] w-full rounded-tile bg-canvas object-cover"
              />
              {editable && (
                <Button
                  variant="quiet"
                  className="mt-1 min-h-11"
                  disabled={busy}
                  onClick={() => drop({ kind: "photo", photoId: photo.id })}
                >
                  {t("brand.images.removePhoto", { n: index + 1 })}
                </Button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-sm text-ink-3">{t("brand.images.noPhotos")}</p>
      )}
      {editable && photos.length < MAX_PHOTOS && (
        <div className="mt-3">
          <input
            ref={photoInput}
            type="file"
            accept={IMAGE_ACCEPT}
            className="sr-only"
            tabIndex={-1}
            aria-hidden="true"
            onChange={(e) => pick("photo", e.currentTarget)}
            data-testid="photo-input"
          />
          <Button variant="secondary" busy={upload.isPending} disabled={busy} onClick={() => photoInput.current?.click()}>
            <Icon name="plus" size={18} />
            {upload.isPending ? t("brand.images.uploading") : t("brand.images.addPhoto")}
          </Button>
        </div>
      )}
      {error && (
        <p role="alert" className="mt-3 text-sm text-danger">
          {error}
        </p>
      )}
    </section>
  );
}

function ChannelPanel({ company, telegramLinked }: { company: Company; telegramLinked: boolean }) {
  const i18n = useI18n();
  const { t, locale } = i18n;
  const id = useId();
  const bot = useQuery(authConfigQueryOptions).data?.botUsername ?? null;
  const connect = useConnectChannel(company.id);
  const disconnect = useDisconnectChannel(company.id);
  const [username, setUsername] = useState("");
  const channel = company.telegramChannel;
  const verified = company.verification === "verified";
  const owner = company.role === "owner";
  const editable = owner && verified && !company.suspended;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!username.trim()) return;
    connect.mutate(username.trim(), {
      onSuccess: () => {
        setUsername("");
        announce(t("brand.channel.connectedAnnounce"));
      },
    });
  }

  return (
    <section aria-labelledby={`${id}-title`} className={panel} data-testid="channel-panel">
      <h2 id={`${id}-title`} className="text-xl font-semibold">
        {t("brand.channel.title")}
      </h2>
      <p className="mt-2 text-[0.9375rem] leading-relaxed text-ink-2">{t("brand.channel.lead")}</p>
      {!verified ? (
        <p className="mt-4 rounded-panel bg-canvas px-4 py-3 text-[0.9375rem] text-ink-2">{t("brand.channel.notVerified")}</p>
      ) : channel ? (
        <div className="mt-4 space-y-3">
          <div className="rounded-panel bg-lime-soft px-4 py-3 text-lime-ink">
            <p className="inline-flex flex-wrap items-center gap-2 font-semibold wrap-break-word">
              <Icon name="telegram" size={18} />
              {t("brand.channel.connected", { title: channel.title ?? channel.username })}
              <span className="font-normal">{channel.username}</span>
            </p>
            <p className="mt-1 text-sm">
              {t("brand.channel.connectedOn", { date: formatDate(channel.connectedAt, locale, { day: "numeric", month: "long" }) })}
            </p>
          </div>
          {channel.lastError && channel.lastErrorAt && (
            <p role="status" className="rounded-panel bg-apricot-soft px-4 py-3 text-[0.9375rem] leading-relaxed text-apricot-ink">
              {t(`brand.channel.lastError.${channel.lastError}`, {
                date: formatDate(channel.lastErrorAt, locale, { day: "numeric", month: "long" }),
              })}
            </p>
          )}
          {owner && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <Button
                variant="secondary"
                busy={disconnect.isPending}
                onClick={() => disconnect.mutate(undefined, { onSuccess: () => announce(t("brand.channel.disconnected")) })}
              >
                {t("brand.channel.disconnect")}
              </Button>
              <p className="text-sm text-ink-3">{t("brand.channel.disconnectNote")}</p>
            </div>
          )}
          {disconnect.isError && (
            <p role="alert" className="text-sm text-danger">
              {errorMessage(i18n, disconnect.error)}
            </p>
          )}
        </div>
      ) : !owner ? (
        <p className="mt-4 text-sm text-ink-3">{t("brand.channel.ownerOnly")}</p>
      ) : (
        <div className="mt-4 space-y-4">
          {!telegramLinked && (
            <p className="rounded-panel bg-apricot-soft px-4 py-3 text-[0.9375rem] leading-relaxed text-apricot-ink">
              {rich(t("brand.channel.notLinked"), {
                link: (chunk) => (
                  <Link to="/settings/account" className="font-semibold underline">
                    {chunk}
                  </Link>
                ),
              })}
            </p>
          )}
          <p className="text-[0.9375rem] leading-relaxed text-ink-2">
            {bot ? t("brand.channel.steps", { bot }) : t("brand.channel.stepsNoBot")}
          </p>
          <form onSubmit={submit} className="flex flex-wrap items-end gap-3">
            <div className="min-w-0 flex-1 basis-56">
              <label htmlFor={`${id}-username`} className="text-sm font-medium">
                {t("brand.channel.label")}
              </label>
              <input
                id={`${id}-username`}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder={CHANNEL_PLACEHOLDER}
                maxLength={100}
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                disabled={!editable || connect.isPending}
                className={cn(fieldClass, "mt-1")}
              />
            </div>
            <Button type="submit" busy={connect.isPending} disabled={!editable || !username.trim()}>
              {t("brand.channel.connect")}
            </Button>
          </form>
          {connect.isError && (
            <p role="alert" className="text-sm text-danger">
              {errorMessage(i18n, connect.error)}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
