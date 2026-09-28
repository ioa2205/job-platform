/**
 * Starting a session after any sign-in method.
 *
 * Browsers get an httpOnly cookie (never a token they could leak). A native app (a later mobile app) asks for
 * the token itself with `X-Client: native`; that is honoured only for requests without an Origin header,
 * which browsers always send on cross-origin requests, so a web page cannot obtain a bearer token this way.
 * The app then sends `Authorization: Bearer <token>` (see http/security.ts).
 */
import type { FastifyReply, FastifyRequest } from "fastify";
import type { SignInMethod } from "../../db/schema.js";
import { setSessionCookie } from "../../http/security.js";
import { createSession, type User } from "./service.js";

export function isNativeClient(request: FastifyRequest): boolean {
  return request.headers["x-client"] === "native" && !request.headers.origin;
}

export type IssuedSession = { token: string; expiresAt: string } | undefined;

export async function issueSession(request: FastifyRequest, reply: FastifyReply, user: User, method: SignInMethod): Promise<IssuedSession> {
  const session = await createSession(user.id, { method, userAgent: request.headers["user-agent"] });
  if (isNativeClient(request)) return { token: session.token, expiresAt: session.expiresAt.toISOString() };
  setSessionCookie(reply, session.token, session.expiresAt);
  return undefined;
}
