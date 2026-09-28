import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef } from "react";
import { api, unwrap } from "@/api/client";
import type { User } from "@/api/types";
import { clearPendingSync, fromApiLocale, hasPendingSync, rememberLocale, toApiLocale, useI18n, type ApiLocale, type Locale } from "@/i18n";
import { sessionKeys, useMe } from "./queries";

function useSaveLocale() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (locale: ApiLocale) => unwrap(api.PATCH("/api/v1/auth/me", { body: { locale } })),
    onSuccess: ({ user }) => queryClient.setQueryData(sessionKeys.me, user),
  });
}

/**
 * Changes the interface language on this device and, when signed in, on the account
 * (so Telegram messages follow). Signed out, the choice is sent after the next sign-in.
 */
export function useChangeLocale() {
  const { setLocale } = useI18n();
  const me = useMe().data;
  const { mutate } = useSaveLocale();

  return useCallback(
    (locale: Locale) => {
      setLocale(locale);
      if (!me) {
        rememberLocale(locale, { pendingSync: true });
        return;
      }
      rememberLocale(locale, { pendingSync: false });
      const apiLocale = toApiLocale(locale);
      if (apiLocale !== me.locale) {
        mutate(apiLocale, { onError: () => rememberLocale(locale, { pendingSync: true }) });
      }
    },
    [me, mutate, setLocale],
  );
}

/**
 * Reconciles this device's language with the account after sign-in: a choice made while signed out
 * is saved to the account; otherwise the account's language wins (keeping this device's Uzbek script).
 */
export function useLocaleSync(me: User | null | undefined) {
  const { locale, setLocale } = useI18n();
  const { mutate, isPending } = useSaveLocale();
  const syncing = useRef(false);

  useEffect(() => {
    if (!me || isPending || syncing.current) return;
    const apiLocale = toApiLocale(locale);
    if (hasPendingSync()) {
      if (apiLocale === me.locale) {
        clearPendingSync();
        return;
      }
      syncing.current = true;
      mutate(apiLocale, {
        onSuccess: () => clearPendingSync(),
        onSettled: () => {
          syncing.current = false;
        },
      });
    } else if (apiLocale !== me.locale) {
      const next = fromApiLocale(me.locale, locale);
      rememberLocale(next, { pendingSync: false });
      setLocale(next);
    }
  }, [me, locale, isPending, mutate, setLocale]);
}
