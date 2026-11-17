/**
 * Sign-in methods beyond email and password: phone number + SMS code, "Confirm in Telegram" (link or QR code
 * to the bot, the web page polls), and "Sign in with Google". Each can create the account on first use, and
 * each can be linked to or removed from an existing account in Settings (keeping at least one way in).
 */
import { eq } from "drizzle-orm";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { config } from "../../config.js";
import { db } from "../../db/client.js";
import { users } from "../../db/schema.js";
import { ApiError } from "../../http/errors.js";
import { currentUser, requireUser } from "../../http/security.js";
import { recordEvent } from "../events/service.js";
import { finishGoogleSignIn, GoogleSignInError, startGoogleSignIn, type GoogleIntent } from "./google-signin.js";
import { PhoneError, signInWithPhone, startPhoneCode, verifyPhoneForUser } from "./phone.js";
import { Locale, SessionOut, UserOut } from "./schemas.js";
import { AuthError, type User } from "./service.js";
import { issueSession } from "./session-http.js";
import { LoginRequestError, pollLoginRequest, startLoginRequest } from "./telegram-confirm.js";
import { accountOut } from "../employers/service.js";

const strict = { rateLimit: { max: config.AUTH_RATE_LIMIT_PER_MINUTE, timeWindow: "1 minute" } };
const OAUTH_COOKIE = config.COOKIE_SECURE ? "__Host-ja_oauth" : "ja_oauth";
const Phone = z.string().min(9).max(20);
const Code = z.string().regex(/^\d{6}$/, "Enter the 6-digit code");

function phoneFailure(err: unknown): never {
  if (err instanceof PhoneError) {
    const status = {
      sms_unavailable: 503,
      invalid_phone: 400,
      too_soon: 429,
      too_many_codes: 429,
      invalid_code: 400,
      too_many_attempts: 429,
      phone_in_use: 409,
    }[err.code];
    throw new ApiError(status, err.code, err.message, err.retryAfterSeconds ? { retryAfterSeconds: err.retryAfterSeconds } : undefined);
  }
  throw err;
}

/** Ways the candidate can sign in; removing one must leave at least one. */
export function signInMethodsOf(u: User): string[] {
  return [
    u.email && u.passwordHash ? "password" : "",
    u.telegramId ? "telegram" : "",
    u.phone ? "phone" : "",
    u.googleSub ? "google" : "",
  ].filter(Boolean);
}

/** Where the browser lands after Google: the web app shows the result. */
const callbackUrl = (params: Record<string, string>) =>
  `${config.WEB_APP_URL}/auth/callback?${new URLSearchParams({ provider: "google", ...params })}`;

export const signInMethodRoutes: FastifyPluginAsyncZod = async (app) => {
  // ── Phone number and SMS code ─────────────────────────────────────────────

  app.post(
    "/phone/start",
    {
      config: { rateLimit: { max: 10, timeWindow: "10 minutes" } },
      schema: {
        tags: ["auth"],
        description: "Sends a 6-digit sign-in code by SMS. Works for new and existing numbers alike (does not reveal which).",
        body: z.object({ phone: Phone }),
        response: { 202: z.object({ resendAfterSeconds: z.number(), expiresInSeconds: z.number() }) },
      },
    },
    async (request, reply) => reply.status(202).send(await startPhoneCode(request.body.phone, "login").catch(phoneFailure)),
  );

  app.post(
    "/phone/verify",
    {
      config: strict,
      schema: {
        tags: ["auth"],
        description: "Signs in with the SMS code; creates the account on first use (`created`).",
        body: z.object({ phone: Phone, code: Code, displayName: z.string().max(100).optional(), locale: Locale.optional() }),
        response: { 200: z.object({ user: UserOut, created: z.boolean(), session: SessionOut }) },
      },
    },
    async (request, reply) => {
      const { phone, code, ...profile } = request.body;
      const { user, created } = await signInWithPhone(phone, code, profile).catch(phoneFailure);
      return { user: await accountOut(user), created, session: await issueSession(request, reply, user, "phone") };
    },
  );

  app.post(
    "/me/phone/start",
    {
      preHandler: requireUser,
      config: { rateLimit: { max: 10, timeWindow: "10 minutes" } },
      schema: {
        tags: ["account"],
        description: "Sends a code to a number the candidate wants to add or change to.",
        body: z.object({ phone: Phone }),
        response: { 202: z.object({ resendAfterSeconds: z.number(), expiresInSeconds: z.number() }) },
      },
    },
    async (request, reply) =>
      reply.status(202).send(await startPhoneCode(request.body.phone, "verify", currentUser(request).id).catch(phoneFailure)),
  );

  app.post(
    "/me/phone/verify",
    {
      preHandler: requireUser,
      config: strict,
      schema: { tags: ["account"], body: z.object({ phone: Phone, code: Code }), response: { 200: z.object({ user: UserOut }) } },
    },
    async (request) => ({
      user: await accountOut(await verifyPhoneForUser(currentUser(request).id, request.body.phone, request.body.code).catch(phoneFailure)),
    }),
  );

  app.delete(
    "/me/phone",
    { preHandler: requireUser, schema: { tags: ["account"], description: "Removes the number, if another way to sign in remains." } },
    async (request, reply) => {
      const user = currentUser(request);
      if (!user.phone) return reply.status(204).send();
      if (signInMethodsOf(user).length < 2) throw new ApiError(409, "last_method", "Add another way to sign in first");
      await db.update(users).set({ phone: null, phoneVerifiedAt: null, updatedAt: new Date() }).where(eq(users.id, user.id));
      await recordEvent({ userId: user.id, actor: "candidate", type: "account.phone_removed" });
      return reply.status(204).send();
    },
  );

  // ── Confirm in Telegram ───────────────────────────────────────────────────

  app.post(
    "/telegram/start",
    {
      config: { rateLimit: { max: 20, timeWindow: "10 minutes" } },
      schema: {
        tags: ["auth"],
        description:
          'Starts sign-in (or sign-up) through the bot: show `url` as a QR code and an "Open Telegram" button, then poll /telegram/poll every 2 seconds until it answers. Expires in 5 minutes.',
        response: { 200: z.object({ requestId: z.uuid(), pollToken: z.string(), url: z.string(), expiresAt: z.string() }) },
      },
    },
    async (request) => {
      try {
        const r = await startLoginRequest(request.headers["user-agent"]);
        return { ...r, expiresAt: r.expiresAt.toISOString() };
      } catch (err) {
        if (err instanceof LoginRequestError) throw new ApiError(503, err.code, err.message);
        throw err;
      }
    },
  );

  app.post(
    "/telegram/poll",
    {
      config: { rateLimit: { max: 120, timeWindow: "1 minute" } },
      schema: {
        tags: ["auth"],
        description: "202 while waiting; 200 with the user once confirmed in the bot; 403 if declined; 410 when expired.",
        body: z.object({ requestId: z.uuid(), pollToken: z.string().min(20).max(100) }),
        response: { 200: z.object({ user: UserOut, session: SessionOut }), 202: z.object({ status: z.literal("pending") }) },
      },
    },
    async (request, reply) => {
      let result;
      try {
        result = await pollLoginRequest(request.body.requestId, request.body.pollToken);
      } catch (err) {
        if (err instanceof LoginRequestError) {
          throw new ApiError(err.code === "denied" ? 403 : err.code === "invalid" ? 404 : 410, err.code, err.message);
        }
        throw err;
      }
      if (result === "pending") return reply.status(202).send({ status: "pending" as const });
      return { user: await accountOut(result), session: await issueSession(request, reply, result, "telegram_confirm") };
    },
  );

  // ── Sign in with Google ───────────────────────────────────────────────────

  app.get(
    "/google/start",
    {
      config: { rateLimit: { max: 30, timeWindow: "10 minutes" } },
      schema: {
        tags: ["auth"],
        description:
          "Navigate the browser here (a link, not fetch) to sign in or sign up with Google; `intent=link` adds Google to the signed-in account. Returns to the web app's /auth/callback.",
        querystring: z.object({ intent: z.enum(["sign_in", "link"]).default("sign_in") }),
      },
    },
    async (request, reply) => {
      const intent: GoogleIntent = request.query.intent;
      if (intent === "link" && !request.auth) return reply.redirect(callbackUrl({ status: "error", code: "signed_out" }));
      try {
        const { url, cookie } = startGoogleSignIn(intent);
        reply.setCookie(OAUTH_COOKIE, cookie, { httpOnly: true, secure: config.COOKIE_SECURE, sameSite: "lax", path: "/", maxAge: 600 });
        return reply.redirect(url);
      } catch (err) {
        if (err instanceof GoogleSignInError) return reply.redirect(callbackUrl({ status: "error", code: err.code }));
        throw err;
      }
    },
  );

  app.get(
    "/google/callback",
    {
      schema: {
        tags: ["auth"],
        description: "Google's redirect target. Signs in (cookie) and redirects to /auth/callback?status=ok|error in the web app.",
        querystring: z.object({
          code: z.string().max(2048).optional(),
          state: z.string().max(200).optional(),
          error: z.string().max(200).optional(),
        }),
      },
    },
    async (request, reply) => {
      const cookie = request.cookies[OAUTH_COOKIE];
      reply.clearCookie(OAUTH_COOKIE, { path: "/", httpOnly: true, secure: config.COOKIE_SECURE, sameSite: "lax" });
      const { code, state, error } = request.query;
      if (error || !code || !state) {
        return reply.redirect(callbackUrl({ status: "error", code: error === "access_denied" ? "access_denied" : "invalid_request" }));
      }
      try {
        const { user, created, intent } = await finishGoogleSignIn({ code, state, cookie, signedIn: request.auth?.user ?? null });
        if (intent === "sign_in") await issueSession(request, reply, user, "google");
        return reply.redirect(callbackUrl({ status: "ok", intent, created: created ? "1" : "0" }));
      } catch (err) {
        if (err instanceof GoogleSignInError) return reply.redirect(callbackUrl({ status: "error", code: err.code }));
        if (err instanceof AuthError && err.code === "account_suspended")
          return reply.redirect(callbackUrl({ status: "error", code: err.code }));
        throw err;
      }
    },
  );

  app.delete(
    "/me/google",
    { preHandler: requireUser, schema: { tags: ["account"], description: "Unlinks Google sign-in, if another way to sign in remains." } },
    async (request, reply) => {
      const user = currentUser(request);
      if (!user.googleSub) return reply.status(204).send();
      if (signInMethodsOf(user).length < 2) throw new ApiError(409, "last_method", "Add another way to sign in first");
      await db.update(users).set({ googleSub: null, updatedAt: new Date() }).where(eq(users.id, user.id));
      await recordEvent({ userId: user.id, actor: "candidate", type: "account.google_unlinked" });
      return reply.status(204).send();
    },
  );
};
