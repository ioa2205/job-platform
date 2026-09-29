import { DownloadLink } from "@/features/telegram/DownloadLink";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { AlertDialog } from "radix-ui";
import { useState, type FormEvent } from "react";
import type { User } from "@/api/types";
import { Button } from "@/components/Button";
import { useI18n } from "@/i18n";
import { announce } from "@/lib/announce";
import { config } from "@/lib/config";
import { errorMessage } from "@/lib/errorMessage";
import { accountApi } from "./queries";
import { Row, Section, dangerAction, inlineField, quietAction } from "./shared";

export function YourData({ user }: { user: User }) {
  const i18n = useI18n();
  const { t } = i18n;
  const client = useQueryClient();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [password, setPassword] = useState("");
  const remove = useMutation({
    mutationFn: () => accountApi.deleteAccount(user.hasPassword ? password : undefined),
    onSuccess: () => {
      client.clear();
      announce(t("settings.account.deleted"));
      void navigate({ to: "/" });
    },
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (typed === "DELETE" && (!user.hasPassword || password)) remove.mutate();
  };
  return (
    <Section title={t("settings.account.data")}>
      <Row
        title={t("settings.account.export")}
        detail={t("settings.account.exportHelp")}
        action={
          <DownloadLink className={quietAction} href={`${config.apiUrl}/api/v1/auth/me/export`} download>
            {t("settings.account.download")}
          </DownloadLink>
        }
      />
      <Row
        title={t("settings.account.delete")}
        detail={t("settings.account.deleteHelp")}
        action={
          <button type="button" className={dangerAction} onClick={() => setOpen(true)}>
            {t("settings.account.deleteAction")}
          </button>
        }
      />
      <AlertDialog.Root open={open} onOpenChange={setOpen}>
        <AlertDialog.Portal>
          <AlertDialog.Overlay className="fixed inset-0 z-40 bg-ink/60" />
          <AlertDialog.Content className="fixed top-1/2 left-1/2 z-50 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-card bg-surface p-7 shadow-menu">
            <AlertDialog.Title className="text-xl font-semibold">{t("settings.account.deleteTitle")}</AlertDialog.Title>
            <AlertDialog.Description className="mt-3 text-ink-2">{t("settings.account.deleteBody")}</AlertDialog.Description>
            <form onSubmit={submit} className="mt-5 space-y-4">
              <label className="block text-sm font-semibold">
                {t("settings.account.deleteType")}
                <input
                  type="text"
                  value={typed}
                  onChange={(event) => setTyped(event.target.value)}
                  className={`${inlineField} mt-1 w-full`}
                />
              </label>
              {user.hasPassword && (
                <label className="block text-sm font-semibold">
                  {t("settings.account.deletePassword")}
                  <input
                    type="password"
                    autoComplete="current-password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    className={`${inlineField} mt-1 w-full`}
                  />
                </label>
              )}
              {remove.error && (
                <p role="alert" className="text-sm text-danger">
                  {errorMessage(i18n, remove.error)}
                </p>
              )}
              <div className="flex justify-end gap-2">
                <AlertDialog.Cancel asChild>
                  <Button variant="secondary">{t("settings.account.cancel")}</Button>
                </AlertDialog.Cancel>
                <Button type="submit" disabled={typed !== "DELETE" || (user.hasPassword && !password)} busy={remove.isPending}>
                  {t("settings.account.deleteAction")}
                </Button>
              </div>
            </form>
          </AlertDialog.Content>
        </AlertDialog.Portal>
      </AlertDialog.Root>
    </Section>
  );
}
