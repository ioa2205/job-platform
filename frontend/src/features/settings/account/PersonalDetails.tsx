import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState } from "react";
import { api, unwrap } from "@/api/client";
import { isApiError } from "@/api/errors";
import type { User } from "@/api/types";
import { Button } from "@/components/Button";
import { Avatar } from "@/features/session/Avatar";
import { sessionKeys } from "@/features/session/queries";
import { displayNameOf } from "@/features/session/user";
import { useI18n } from "@/i18n";
import { errorMessage } from "@/lib/errorMessage";
import { cn } from "@/lib/cn";
import { shrinkImage } from "@/lib/shrinkImage";

export function PersonalDetails({ user, profile = false, summary }: { user: User; profile?: boolean; summary?: string }) {
  const { t } = useI18n();
  const [editing, setEditing] = useState(false);
  const id = useId();
  return (
    <section aria-label={t("personal.title")} className={profile ? "" : "rounded-card bg-surface p-6 sm:p-8"}>
      <div className={cn("flex gap-5", profile ? "flex-wrap items-center sm:gap-7" : "flex-wrap items-center")}>
        <Avatar user={user} className={profile ? "size-20 shrink-0 text-3xl sm:size-24" : "size-20 text-3xl"} />
        <div className="min-w-0 flex-1">
          {!profile && <p className="mb-2 text-sm font-semibold text-ink-3">{t("personal.title")}</p>}
          <h2 className={profile ? "font-display text-2xl leading-snug wrap-anywhere sm:text-display-md" : "text-2xl font-semibold"}>
            {displayNameOf(user) || t("account.fallbackName")}
          </h2>
          <p className="mt-2 text-ink-2">{summary || t("personal.intro")}</p>
          <button
            type="button"
            aria-expanded={editing}
            aria-controls={id}
            onClick={() => setEditing(!editing)}
            className="mt-2 min-h-11 rounded-full font-semibold text-ink"
          >
            {editing ? t("personal.close") : t("personal.edit")}
          </button>
        </div>
      </div>
      {editing && (
        <div id={id} className="mt-5">
          <DetailsEditor user={user} />
        </div>
      )}
    </section>
  );
}

function DetailsEditor({ user }: { user: User }) {
  const i18n = useI18n();
  const { t } = i18n;
  const client = useQueryClient();
  const [name, setName] = useState(user.displayName ?? "");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const picker = useRef<HTMLInputElement>(null);
  const id = useId();
  useEffect(() => {
    if (preview) return () => URL.revokeObjectURL(preview);
  }, [preview]);
  const update = ({ user: next }: { user: User }) => {
    client.setQueryData(sessionKeys.me, next);
    void client.invalidateQueries({ queryKey: ["profile", "cv-preview"] });
    void client.invalidateQueries({ queryKey: ["applications"] });
  };
  const saveName = useMutation({
    mutationFn: (displayName: string) => unwrap(api.PATCH("/api/v1/auth/me", { body: { displayName } })),
    onSuccess: (data) => {
      update(data);
      setName(data.user.displayName ?? "");
      setNotice(t("personal.nameSaved"));
    },
  });
  const photo = useMutation({
    mutationFn: async (next: File | null) => {
      if (!next) return unwrap(api.DELETE("/api/v1/auth/me/photo"));
      const body = new FormData();
      body.append("file", await shrinkImage(next));
      return unwrap(api.POST("/api/v1/auth/me/photo", { body: body as never, bodySerializer: (value) => value as unknown as FormData }));
    },
    onSuccess: (data) => {
      update(data);
      setFile(null);
      setPreview(null);
      setProblem(null);
      setNotice(t(data.user.avatarUrl ? "personal.photoSaved" : "personal.photoRemoved"));
    },
    onError: (error) =>
      setProblem(
        isApiError(error) && error.code === "photo_too_large"
          ? t("personal.tooLarge")
          : isApiError(error) && error.code === "invalid_photo"
            ? t("personal.invalidPhoto")
            : errorMessage(i18n, error),
      ),
  });
  const field = "h-12 w-full min-w-0 rounded-panel bg-canvas px-4 outline-none focus-visible:shadow-[0_0_0_3px_var(--d09-lime)]";
  return (
    <fieldset disabled={saveName.isPending || photo.isPending} className="min-w-0 space-y-6 rounded-panel bg-surface p-4 sm:p-5">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          setNotice("");
          if (name.trim()) saveName.mutate(name.trim());
        }}
        className="space-y-3"
      >
        <label htmlFor={`${id}-name`} className="block text-sm font-semibold">
          {t("personal.name")}
        </label>
        <input
          id={`${id}-name`}
          autoComplete="name"
          required
          maxLength={100}
          value={name}
          onChange={(event) => {
            setName(event.target.value);
            setNotice("");
          }}
          className={field}
        />
        <Button type="submit" busy={saveName.isPending} disabled={!name.trim() || name.trim() === user.displayName}>
          {t("personal.saveName")}
        </Button>
        {saveName.error && (
          <p role="alert" className="text-sm text-danger">
            {errorMessage(i18n, saveName.error)}
          </p>
        )}
      </form>
      <div>
        <h3 className="text-sm font-semibold">{t("personal.photo")}</h3>
        <p className="mt-2 text-sm leading-relaxed text-ink-3" id={`${id}-help`}>
          {t("personal.photoHelp")}
        </p>
        {file && preview && <img src={preview} alt={t("personal.preview")} className="mt-4 size-28 rounded-full object-cover" />}
        <input
          ref={picker}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          aria-label={t("personal.choosePhoto")}
          aria-describedby={`${id}-help`}
          className="hidden"
          onChange={(event) => {
            const next = event.target.files?.[0];
            event.target.value = "";
            if (!next) return;
            setNotice("");
            setProblem(null);
            if (next.size > 5 * 1024 * 1024) {
              setProblem(t("personal.tooLarge"));
              return;
            }
            if (!/\.(jpe?g|png|webp)$/i.test(next.name) && !["image/jpeg", "image/png", "image/webp"].includes(next.type)) {
              setProblem(t("personal.invalidPhoto"));
              return;
            }
            setFile(next);
            setPreview(URL.createObjectURL(next));
          }}
        />
        <div className="mt-4 flex flex-wrap gap-2">
          <Button variant="secondary" disabled={photo.isPending} onClick={() => picker.current?.click()}>
            {t(user.avatarUrl || file ? "personal.changePhoto" : "personal.choosePhoto")}
          </Button>
          {file ? (
            <>
              <Button
                busy={photo.isPending}
                onClick={() => {
                  setProblem(null);
                  setNotice("");
                  photo.mutate(file);
                }}
              >
                {t("personal.savePhoto")}
              </Button>
              <Button
                variant="quiet"
                disabled={photo.isPending}
                onClick={() => {
                  setFile(null);
                  setPreview(null);
                  setProblem(null);
                }}
              >
                {t("onboarding.facts.cancel")}
              </Button>
            </>
          ) : (
            user.avatarUrl && (
              <Button
                variant="quiet"
                busy={photo.isPending}
                onClick={() => {
                  setProblem(null);
                  setNotice("");
                  photo.mutate(null);
                }}
              >
                {t("personal.removePhoto")}
              </Button>
            )
          )}
        </div>
        {problem && (
          <p role="alert" className="mt-3 text-sm text-danger">
            {problem}
          </p>
        )}
      </div>
      {notice && (
        <p role="status" className="rounded-panel bg-lime-soft px-4 py-3 text-sm font-medium text-ink">
          {notice}
        </p>
      )}
    </fieldset>
  );
}
