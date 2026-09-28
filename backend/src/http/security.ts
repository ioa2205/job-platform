/**
 * Request authentication and CSRF protection.
 *
 * Sessions: an httpOnly, SameSite=Lax cookie holding a random token (hash stored server-side).
 * In production the cookie uses the __Host- prefix (Secure, Path=/, no Domain).
 *
 * Native apps (later) use `Authorization: Bearer <token>` instead of the cookie; see modules/auth/session-http.ts.
 *
 * CSRF: every state-changing request must carry the `X-Requested-With: fetch` header. Browsers only send
 * custom headers cross-origin after a CORS preflight, which is limited to CORS_ORIGINS. When an Origin
 * header is present it must also be on that list.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import fp from "fastify-plugin";
import { config, corsOrigins } from "../config.js";
import { userForSession, type User } from "../modules/auth/service.js";
import { ApiError, forbidden, unauthorized } from "./errors.js";

export const SESSION_COOKIE = config.COOKIE_SECURE ? "__Host-ja_session" : "ja_session";

declare module "fastify" {
  interface FastifyRequest {
    auth: { user: User; sessionId: string } | null;
  }
}

export function setSessionCookie(reply: FastifyReply, token: string, expiresAt: Date) {
  reply.setCookie(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: config.COOKIE_SECURE,
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });
}

export function clearSessionCookie(reply: FastifyReply) {
  reply.clearCookie(SESSION_COOKIE, { path: "/", httpOnly: true, secure: config.COOKIE_SECURE, sameSite: "lax" });
}

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/** Telegram's webhook: authenticated by its secret header instead of CSRF checks (Telegram is not a browser). */
export const TELEGRAM_WEBHOOK_PATH = "/telegram/webhook";

export const securityPlugin = fp(async (app: FastifyInstance) => {
  app.decorateRequest("auth", null);

  app.addHook("onRequest", async (request) => {
    if (request.url === TELEGRAM_WEBHOOK_PATH) return;
    if (!SAFE_METHODS.has(request.method)) {
      const origin = request.headers.origin;
      if (origin && !corsOrigins.includes(origin)) throw new ApiError(403, "bad_origin", "Request origin is not allowed");
      if (request.headers["x-requested-with"] !== "fetch") {
        throw new ApiError(403, "csrf", "Missing X-Requested-With header");
      }
    }
    const token = request.cookies[SESSION_COOKIE];
    if (token) request.auth = await userForSession(token);
    else {
      // Native apps (no Origin header, no cookie) send the session token as a bearer token.
      const bearer = /^Bearer ([\w-]{20,100})$/.exec(request.headers.authorization ?? "")?.[1];
      if (bearer && !request.headers.origin) request.auth = await userForSession(bearer);
    }
  });
});

export async function requireUser(request: FastifyRequest) {
  if (!request.auth) throw unauthorized();
}

export async function requireAdmin(request: FastifyRequest) {
  if (!request.auth) throw unauthorized();
  if (request.auth.user.role !== "admin") throw forbidden();
}

/** The signed-in user; only call after requireUser. */
export function currentUser(request: FastifyRequest): User {
  if (!request.auth) throw unauthorized();
  return request.auth.user;
}
