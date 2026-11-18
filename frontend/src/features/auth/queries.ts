import { useMutation } from "@tanstack/react-query";
import { api, unwrap } from "@/api/client";
import type { ApiLocale } from "@/i18n";
import { config } from "@/lib/config";

/** Sign in or sign up with Google: a full-page visit to the API, which returns to /auth/callback. */
export const googleStartUrl = `${config.apiUrl}/api/v1/auth/google/start`;

export function useTelegramStart() {
  return useMutation({ mutationFn: () => unwrap(api.POST("/api/v1/auth/telegram/start")) });
}

/** 202 { status: "pending" } while waiting; { user } once confirmed; ApiError "denied" / "expired" / "invalid" otherwise. */
export const pollTelegram = (body: { requestId: string; pollToken: string }) => unwrap(api.POST("/api/v1/auth/telegram/poll", { body }));

export function usePhoneStart() {
  return useMutation({ mutationFn: (phone: string) => unwrap(api.POST("/api/v1/auth/phone/start", { body: { phone } })) });
}

export function usePhoneVerify() {
  return useMutation({
    mutationFn: (body: { phone: string; code: string; locale: ApiLocale }) => unwrap(api.POST("/api/v1/auth/phone/verify", { body })),
  });
}

export function useEmailLogin() {
  return useMutation({
    mutationFn: (body: { email: string; password: string }) => unwrap(api.POST("/api/v1/auth/login", { body })),
  });
}

export function useRecover() {
  return useMutation({ mutationFn: (email: string) => unwrap(api.POST("/api/v1/auth/recover", { body: { email } })) });
}

export function useMagicSignIn() {
  return useMutation({ mutationFn: (code: string) => unwrap(api.POST("/api/v1/auth/magic", { body: { code } })) });
}

export function useEmailCodeStart() {
  return useMutation({
    mutationFn: (body: { email: string; purpose: "signup" | "reset"; locale: ApiLocale }) =>
      unwrap(api.POST("/api/v1/auth/email/start", { body })),
  });
}

export function useEmailSignUp() {
  return useMutation({
    mutationFn: (body: { email: string; code: string; password: string; displayName?: string; locale: ApiLocale }) =>
      unwrap(api.POST("/api/v1/auth/email/signup", { body })),
  });
}

export function useEmailReset() {
  return useMutation({
    mutationFn: (body: { email: string; code: string; password: string }) => unwrap(api.POST("/api/v1/auth/email/reset", { body })),
  });
}
