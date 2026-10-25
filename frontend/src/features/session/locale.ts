import { useIsMutating, useMutation, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef } from "react";
import { api, unwrap } from "@/api/client";
import type { User } from "@/api/types";
import { clearPendingSync, fromApiLocale, hasPendingSync, initialLocale, rememberLocale, toApiLocale, useI18n, type Locale } from "@/i18n";
import { sessionKeys, useMe } from "./queries";

const saveLocaleKey = ["session", "save-locale"] as const;

function useSaveLocale() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: saveLocaleKey,
    // Several menus may request a change. Keep writes ordered even when the connection is slow.
    scope: { id: "session-locale" },
    mutationFn: ({ userId, locale }: { userId: string; locale: Locale }) => {
      if (queryClient.getQueryData<User | null>(sessionKeys.me)?.id !== userId) throw new Error("Locale save session changed");
      return unwrap(api.PATCH("/api/v1/auth/me", { body: { locale: toApiLocale(locale) } }));
    },
    onSuccess: ({ user }, { userId, locale }) => {
      if (user.id !== userId || queryClient.getQueryData<User | null>(sessionKeys.me)?.id !== userId) return;
      // A delayed locale response must not undo newer edits to the name, avatar or other account details.
      queryClient.setQueryData<User | null>(sessionKeys.me, (current) => (current ? { ...current, locale: user.locale } : current));
      if (queryClient.isMutating({ mutationKey: saveLocaleKey }) === 1 && toApiLocale(initialLocale()) === toApiLocale(locale)) {
        clearPendingSync();
      }
    },
  });
}

/**
 * Changes the interface language on this device and, when signed in, on the account
 * (so Telegram messages follow). Signed out, the choice is sent after the next sign-in.
 */
export function useChangeLocale() {
  const { setLocale } = useI18n();
  const queryClient = useQueryClient();
  const me = useMe().data;
  const { mutate } = useSaveLocale();

  return useCallback(
    (locale: Locale) => {
      // Mark the device choice before rendering it, so account synchronization cannot roll it back.
      rememberLocale(locale, { pendingSync: true });
      setLocale(locale);
      if (!me) return;
      const apiLocale = toApiLocale(locale);
      // Returning to the original language still needs a final write if an earlier choice is in flight.
      if (apiLocale !== me.locale || queryClient.isMutating({ mutationKey: saveLocaleKey })) mutate({ userId: me.id, locale });
      else clearPendingSync();
    },
    [me, mutate, queryClient, setLocale],
  );
}

/**
 * Reconciles this device's language with the account after sign-in: a choice made while signed out
 * is saved to the account; otherwise the account's language wins (keeping this device's Uzbek script).
 */
export function useLocaleSync(me: User | null | undefined) {
  const { locale, setLocale } = useI18n();
  const { mutate } = useSaveLocale();
  const saving = useIsMutating({ mutationKey: saveLocaleKey });
  const attempted = useRef<string | null>(null);

  useEffect(() => {
    if (!me) {
      attempted.current = null;
      return;
    }
    const attempt = `${me.id}:${locale}`;
    if (saving) {
      attempted.current = attempt;
      return;
    }
    const apiLocale = toApiLocale(locale);
    if (hasPendingSync()) {
      if (apiLocale === me.locale) {
        clearPendingSync();
        return;
      }
      // A failed background save stays pending until another choice, sign-in or reload; never loop.
      if (attempted.current !== attempt) {
        attempted.current = attempt;
        mutate({ userId: me.id, locale });
      }
    } else {
      attempted.current = null;
      if (apiLocale !== me.locale) {
        const next = fromApiLocale(me.locale, locale);
        rememberLocale(next, { pendingSync: false });
        setLocale(next);
      }
    }
  }, [me, locale, saving, mutate, setLocale]);
}
