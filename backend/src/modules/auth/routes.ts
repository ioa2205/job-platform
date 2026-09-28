import { eq, inArray } from "drizzle-orm";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { aiStatus } from "../../ai/index.js";
import { config } from "../../config.js";
import { db } from "../../db/client.js";
import { answers, applications, documents, events, facts, matches, preferences, users } from "../../db/schema.js";
import { ApiError, badRequest, notFound } from "../../http/errors.js";
import { clearSessionCookie, currentUser, requireUser, setSessionCookie } from "../../http/security.js";
import { deleteFile } from "../../lib/storage.js";
import { logger } from "../../logger.js";
import { recordEvent } from "../events/service.js";
import { disconnect, listConnections } from "../connections/service.js";
import { sendLoginLink } from "../notifications/telegram.js";
import {
  AuthError,
  changePassword,
  confirmPassword,
  consumeOneTimeCode,
  createOneTimeCode,
  createSession,
  describeDevice,
  listSessions,
  revokeAllSessions,
  revokeOwnSession,
  login,
  publicUser,
  register,
  revokeSession,
  userForTelegram,
} from "./service.js";
import { verifyLoginWidget, verifyMiniAppInitData } from "./telegram.js";

const Locale = z.enum(["uz", "ru", "en"]);
const Email = z.email().max(254);

const UserOut = z.object({
  id: z.uuid(),
  email: z.string().nullable(),
  displayName: z.string().nullable(),
  locale: Locale,
  role: z.enum(["candidate", "admin"]),
  paused: z.boolean(),
  onboardingStep: z.enum(["cv", "facts", "preferences", "done"]),
  telegram: z.object({ linked: z.boolean(), username: z.string().nullable() }),
  hasPassword: z.boolean(),
  createdAt: z.string(),
});

// Brute-force protection for credential endpoints (per IP).
const strict = { rateLimit: { max: config.AUTH_RATE_LIMIT_PER_MINUTE, timeWindow: "1 minute" } };

function authFailure(err: unknown): never {
  if (err instanceof AuthError) {
    const status =
      err.code === "invalid_credentials"
        ? 401
        : err.code === "too_many_attempts"
          ? 429
          : err.code === "email_taken" || err.code === "telegram_in_use"
            ? 409
            : 400;
    throw new ApiError(status, err.code, err.message);
  }
  throw err;
}

export const authRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    "/config",
    {
      schema: {
        tags: ["auth"],
        response: { 200: z.object({ botUsername: z.string().nullable(), aiEnabled: z.boolean(), telegramEnabled: z.boolean() }) },
      },
    },
    async () => ({
      botUsername: config.TELEGRAM_BOT_USERNAME || null,
      aiEnabled: aiStatus().enabled,
      telegramEnabled: !!config.TELEGRAM_BOT_TOKEN,
    }),
  );

  app.post(
    "/register",
    {
      config: strict,
      schema: {
        tags: ["auth"],
        body: z.object({
          email: Email,
          password: z.string().max(128),
          displayName: z.string().max(100).optional(),
          locale: Locale.default("uz"),
        }),
        response: { 201: z.object({ user: UserOut }) },
      },
    },
    async (request, reply) => {
      const user = await register(request.body).catch(authFailure);
      const session = await createSession(user.id, { method: "registration", userAgent: request.headers["user-agent"] });
      setSessionCookie(reply, session.token, session.expiresAt);
      return reply.status(201).send({ user: publicUser(user) });
    },
  );

  app.post(
    "/login",
    {
      config: strict,
      schema: {
        tags: ["auth"],
        body: z.object({ email: Email, password: z.string().max(128) }),
        response: { 200: z.object({ user: UserOut }) },
      },
    },
    async (request, reply) => {
      const user = await login(request.body.email, request.body.password).catch(authFailure);
      const session = await createSession(user.id, { method: "password", userAgent: request.headers["user-agent"] });
      setSessionCookie(reply, session.token, session.expiresAt);
      return { user: publicUser(user) };
    },
  );

  app.post("/logout", { schema: { tags: ["auth"] } }, async (request, reply) => {
    if (request.auth) await revokeSession(request.auth.sessionId);
    clearSessionCookie(reply);
    return reply.status(204).send();
  });

  app.post(
    "/telegram",
    {
      config: strict,
      schema: {
        tags: ["auth"],
        description: "Sign in from the Telegram Mini App (initData) or the Telegram Login Widget (widget).",
        body: z.object({
          initData: z.string().max(4096).optional(),
          widget: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
        }),
        response: { 200: z.object({ user: UserOut }) },
      },
    },
    async (request, reply) => {
      const { initData, widget } = request.body;
      const tg = initData
        ? verifyMiniAppInitData(initData, config.TELEGRAM_BOT_TOKEN)
        : widget
          ? verifyLoginWidget(widget, config.TELEGRAM_BOT_TOKEN)
          : null;
      if (!tg) throw new ApiError(401, "invalid_telegram_data", "Telegram sign-in could not be verified");
      const user = await userForTelegram(tg);
      const session = await createSession(user.id, {
        method: initData ? "telegram_mini_app" : "telegram_widget",
        userAgent: request.headers["user-agent"],
      });
      setSessionCookie(reply, session.token, session.expiresAt);
      await recordEvent({ userId: user.id, actor: "candidate", type: "auth.login", data: { method: initData ? "mini_app" : "widget" } });
      return { user: publicUser(user) };
    },
  );

  app.post(
    "/magic",
    {
      config: strict,
      schema: { tags: ["auth"], body: z.object({ code: z.string().min(10).max(100) }), response: { 200: z.object({ user: UserOut }) } },
    },
    async (request, reply) => {
      const userId = await consumeOneTimeCode(request.body.code, "login").catch(authFailure);
      const user = (await db.query.users.findFirst({ where: eq(users.id, userId) }))!;
      const session = await createSession(user.id, { method: "telegram_link", userAgent: request.headers["user-agent"] });
      setSessionCookie(reply, session.token, session.expiresAt);
      await recordEvent({ userId, actor: "candidate", type: "auth.login", data: { method: "telegram_link" } });
      return { user: publicUser(user) };
    },
  );

  app.post(
    "/recover",
    {
      config: { rateLimit: { max: 5, timeWindow: "15 minutes" } },
      schema: {
        tags: ["auth"],
        description: "Sends a one-time sign-in link to the Telegram account linked to this email. Always returns 202.",
        body: z.object({ email: Email }),
      },
    },
    async (request, reply) => {
      const user = await db.query.users.findFirst({ where: eq(users.email, request.body.email.trim().toLowerCase()) });
      if (user?.telegramId) {
        const code = await createOneTimeCode(user.id, "login", 15);
        await sendLoginLink(user, code).catch((err) => logger.warn({ err }, "Could not send recovery link"));
      }
      return reply.status(202).send();
    },
  );

  // ── Signed-in user ────────────────────────────────────────────────────────

  app.get(
    "/me",
    { preHandler: requireUser, schema: { tags: ["account"], response: { 200: z.object({ user: UserOut }) } } },
    async (request) => ({
      user: publicUser(currentUser(request)),
    }),
  );

  app.patch(
    "/me",
    {
      preHandler: requireUser,
      schema: {
        tags: ["account"],
        body: z.object({
          displayName: z.string().max(100).nullable().optional(),
          locale: Locale.optional(),
          paused: z.boolean().optional(),
        }),
        response: { 200: z.object({ user: UserOut }) },
      },
    },
    async (request) => {
      const user = currentUser(request);
      const [updated] = await db
        .update(users)
        .set({ ...request.body, updatedAt: new Date() })
        .where(eq(users.id, user.id))
        .returning();
      if (request.body.paused !== undefined && request.body.paused !== user.paused) {
        await recordEvent({ userId: user.id, actor: "candidate", type: request.body.paused ? "assistant.paused" : "assistant.resumed" });
      }
      return { user: publicUser(updated!) };
    },
  );

  app.post(
    "/me/password",
    {
      preHandler: requireUser,
      config: strict,
      schema: { tags: ["account"], body: z.object({ current: z.string().max(128).nullable().optional(), next: z.string().max(128) }) },
    },
    async (request, reply) => {
      await changePassword(currentUser(request), request.body.current ?? null, request.body.next, request.auth!.sessionId).catch(
        authFailure,
      );
      return reply.status(204).send();
    },
  );

  const SessionOut = z.object({
    id: z.string(),
    method: z.enum(["password", "registration", "telegram_mini_app", "telegram_widget", "telegram_link"]),
    device: z.string().nullable(),
    createdAt: z.string(),
    lastUsedAt: z.string(),
    current: z.boolean(),
  });

  app.get(
    "/me/sessions",
    {
      preHandler: requireUser,
      schema: {
        tags: ["account"],
        description: "Devices and apps where the candidate is signed in, most recently used first.",
        response: { 200: z.object({ items: z.array(SessionOut) }) },
      },
    },
    async (request) => {
      const rows = await listSessions(currentUser(request).id);
      return {
        items: rows.map((s) => ({
          id: s.id,
          method: s.method,
          device: describeDevice(s.userAgent),
          createdAt: s.createdAt.toISOString(),
          lastUsedAt: s.lastUsedAt.toISOString(),
          current: s.id === request.auth!.sessionId,
        })),
      };
    },
  );

  app.delete(
    "/me/sessions/:id",
    {
      preHandler: requireUser,
      schema: {
        tags: ["account"],
        description: "Signs out one device. Signing out the current one also clears its cookie.",
        params: z.object({ id: z.uuid() }),
      },
    },
    async (request, reply) => {
      const user = currentUser(request);
      if (!(await revokeOwnSession(user.id, request.params.id))) throw notFound("Session");
      await recordEvent({
        userId: user.id,
        actor: "candidate",
        type: "auth.session_revoked",
        entityType: "session",
        entityId: request.params.id,
      });
      if (request.params.id === request.auth!.sessionId) clearSessionCookie(reply);
      return reply.status(204).send();
    },
  );

  app.post(
    "/me/sessions/revoke-others",
    {
      preHandler: requireUser,
      config: strict,
      schema: { tags: ["account"], description: "Signs out every other device.", response: { 200: z.object({ revoked: z.number() }) } },
    },
    async (request) => {
      const user = currentUser(request);
      const revoked = await revokeAllSessions(user.id, request.auth!.sessionId);
      await recordEvent({ userId: user.id, actor: "candidate", type: "auth.sessions_revoked", data: { count: revoked } });
      return { revoked };
    },
  );

  app.post(
    "/me/telegram-link",
    {
      preHandler: requireUser,
      schema: { tags: ["account"], response: { 200: z.object({ url: z.string(), expiresInMinutes: z.number() }) } },
    },
    async (request) => {
      if (!config.TELEGRAM_BOT_USERNAME) throw new ApiError(503, "telegram_unavailable", "Telegram is not set up yet");
      const code = await createOneTimeCode(currentUser(request).id, "telegram_link", 15);
      return { url: `https://t.me/${config.TELEGRAM_BOT_USERNAME}?start=link_${code}`, expiresInMinutes: 15 };
    },
  );

  app.get(
    "/me/export",
    { preHandler: requireUser, schema: { tags: ["account"], description: "Everything stored about the signed-in user, as JSON." } },
    async (request, reply) => {
      const user = currentUser(request);
      const [prefs, factRows, answerRows, docRows, matchRows, applicationRows, sessionRows, eventRows, connectionRows] = await Promise.all([
        db.query.preferences.findFirst({ where: eq(preferences.userId, user.id) }),
        db.select().from(facts).where(eq(facts.userId, user.id)),
        db.select().from(answers).where(eq(answers.userId, user.id)),
        db
          .select({ id: documents.id, filename: documents.filename, mimeType: documents.mimeType, createdAt: documents.createdAt })
          .from(documents)
          .where(eq(documents.userId, user.id)),
        db.select().from(matches).where(eq(matches.userId, user.id)),
        db.select().from(applications).where(eq(applications.userId, user.id)),
        listSessions(user.id),
        db.select().from(events).where(eq(events.userId, user.id)),
        listConnections(user.id),
      ]);
      await recordEvent({ userId: user.id, actor: "candidate", type: "account.exported" });
      reply.header("content-disposition", `attachment; filename="${config.APP_NAME.toLowerCase()}-export.json"`);
      return {
        exportedAt: new Date().toISOString(),
        user: publicUser(user),
        preferences: prefs ?? null,
        facts: factRows,
        answers: answerRows,
        documents: docRows,
        matches: matchRows,
        applications: applicationRows,
        sessions: sessionRows.map((s) => ({ ...s, userAgent: undefined, device: describeDevice(s.userAgent) })),
        history: eventRows,
        connectedAccounts: connectionRows.map((c) => ({
          provider: c.provider,
          email: c.accountEmail,
          scopes: c.scopes,
          status: c.status,
          connectedAt: c.connectedAt,
        })),
      };
    },
  );

  app.delete(
    "/me",
    {
      preHandler: requireUser,
      config: strict,
      schema: {
        tags: ["account"],
        description: "Permanently deletes the account and all its data. Accounts with a password must re-enter it.",
        body: z.object({ confirm: z.literal("DELETE"), password: z.string().max(128).optional() }),
      },
    },
    async (request, reply) => {
      const user = currentUser(request);
      if (request.body.confirm !== "DELETE") throw badRequest("Confirmation missing");
      await confirmPassword(user, request.body.password).catch(authFailure);
      for (const c of await listConnections(user.id)) await disconnect(user.id, c.provider).catch(() => undefined);
      const docs = await db.select({ storageKey: documents.storageKey }).from(documents).where(eq(documents.userId, user.id));
      for (const d of docs) await deleteFile(d.storageKey).catch(() => undefined);
      await db.delete(users).where(inArray(users.id, [user.id]));
      logger.info({ userId: user.id }, "Account deleted by its owner");
      clearSessionCookie(reply);
      return reply.status(204).send();
    },
  );
};
